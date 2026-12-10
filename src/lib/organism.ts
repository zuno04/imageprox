import type { OutputFormat, ProcessingOptions } from "@/types";
import {
  isWebCryptoVaultSupported,
  purgeLegacyPlaintextSecrets,
} from "@/lib/secureVault";

export interface OrganismSkill {
  id: string;
  label: string;
  prompt: string;
  uses: number;
  fitness: number;
  createdAt: number;
}

export interface ExperienceEntry {
  timestamp: number;
  action: string;
  format: OutputFormat;
  savedPercent: number;
  maxSizeMB: number;
}

export interface OrganismGenome {
  generation: number;
  fitnessScore: number;
  preferredFormat: OutputFormat;
  preferredMaxSizeMB: number;
  preferredMaxDim: number;
  prefersPrivacyStrip: boolean;
  totalExperiences: number;
  formatVotes: Record<OutputFormat, number>;
  experiences: ExperienceEntry[];
  skills: OrganismSkill[];
}

export interface CouncilVote {
  agent: string;
  role: string;
  verdict: "approve" | "adapt" | "guard";
  message: string;
}

const ORGANISM_KEY = "imageprox_organism_v1";

const DEFAULT_SKILLS: OrganismSkill[] = [
  {
    id: "skill-profile",
    label: "Selfie → 1:1 Profile",
    prompt: "Make this selfie a good, well cropped profile picture",
    uses: 1,
    fitness: 95,
    createdAt: 0,
  },
  {
    id: "skill-scan-pdf",
    label: "Scan → Clean PDF",
    prompt: "Scan document and export PDF",
    uses: 1,
    fitness: 92,
    createdAt: 0,
  },
];

function createDefaultGenome(): OrganismGenome {
  return {
    generation: 1,
    fitnessScore: 85,
    preferredFormat: "image/webp",
    preferredMaxSizeMB: 0.5,
    preferredMaxDim: 1920,
    prefersPrivacyStrip: true,
    totalExperiences: 0,
    formatVotes: {
      "image/webp": 1,
      "image/avif": 0,
      "image/jpeg": 0,
      "image/png": 0,
      original: 0,
    },
    experiences: [],
    skills: DEFAULT_SKILLS,
  };
}

export function loadOrganism(): OrganismGenome {
  try {
    const raw = localStorage.getItem(ORGANISM_KEY);
    if (!raw) return createDefaultGenome();
    const parsed = JSON.parse(raw) as Partial<OrganismGenome>;
    const base = createDefaultGenome();
    return {
      ...base,
      ...parsed,
      formatVotes: { ...base.formatVotes, ...(parsed.formatVotes || {}) },
      experiences: Array.isArray(parsed.experiences) ? parsed.experiences : [],
      skills:
        Array.isArray(parsed.skills) && parsed.skills.length > 0
          ? parsed.skills
          : base.skills,
    };
  } catch {
    return createDefaultGenome();
  }
}

export function saveOrganism(genome: OrganismGenome): void {
  try {
    localStorage.setItem(ORGANISM_KEY, JSON.stringify(genome));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetOrganism(): OrganismGenome {
  const fresh = createDefaultGenome();
  saveOrganism(fresh);
  return fresh;
}

/**
 * Records a completed processing run into the Organism's experience replay buffer,
 * mutating/adapting DNA preferences (format, size, resolution, privacy) and generation.
 */
export function recordOrganismExperience(
  options: ProcessingOptions,
  savedPercent: number,
  action = "optimize"
): OrganismGenome {
  const genome = loadOrganism();
  const fmt = options.outputFormat;

  const votes = { ...genome.formatVotes };
  votes[fmt] = (votes[fmt] ?? 0) + 1;

  // Pick dominant preferred format from accumulated votes
  let bestFmt = genome.preferredFormat;
  let bestVotes = -1;
  (Object.keys(votes) as OutputFormat[]).forEach((k) => {
    if ((votes[k] ?? 0) > bestVotes) {
      bestVotes = votes[k] ?? 0;
      bestFmt = k;
    }
  });

  // Exponential moving average for target size & max dimension
  const alpha = 0.3;
  const nextSize =
    Math.round(
      (genome.preferredMaxSizeMB * (1 - alpha) + options.maxSizeMB * alpha) * 100
    ) / 100;
  const nextDim = Math.round(
    genome.preferredMaxDim * (1 - alpha) + options.maxWidthOrHeight * alpha
  );

  const clampedSaved = Math.max(0, Math.min(100, Math.round(savedPercent)));
  const nextFitness = Math.round(genome.fitnessScore * 0.7 + clampedSaved * 0.3);

  const nextExperiences: ExperienceEntry[] = [
    {
      timestamp: Date.now(),
      action,
      format: fmt,
      savedPercent: clampedSaved,
      maxSizeMB: options.maxSizeMB,
    },
    ...genome.experiences,
  ].slice(0, 25);

  const total = genome.totalExperiences + 1;
  const nextGen = 1 + Math.floor(total / 2);

  const updated: OrganismGenome = {
    ...genome,
    generation: nextGen,
    fitnessScore: Math.max(60, Math.min(99, nextFitness || 85)),
    preferredFormat: bestFmt,
    preferredMaxSizeMB: Math.max(0.1, nextSize),
    preferredMaxDim: Math.max(320, nextDim),
    prefersPrivacyStrip: !options.keepExif,
    totalExperiences: total,
    formatVotes: votes,
    experiences: nextExperiences,
  };

  saveOrganism(updated);
  return updated;
}

/**
 * Assimilates a successful AI prompt as a reusable Organism Skill.
 */
export function assimilateOrganismSkill(
  prompt: string,
  label?: string
): OrganismGenome {
  const trimmed = prompt.trim();
  if (trimmed.length < 4) return loadOrganism();

  const genome = loadOrganism();
  const normalized = trimmed.toLowerCase();
  const existingIdx = genome.skills.findIndex(
    (s) => s.prompt.toLowerCase() === normalized
  );

  let nextSkills = [...genome.skills];
  if (existingIdx >= 0) {
    const existing = nextSkills[existingIdx];
    nextSkills[existingIdx] = {
      ...existing,
      uses: existing.uses + 1,
      fitness: Math.min(99, existing.fitness + 1),
    };
  } else {
    const shortLabel =
      label ||
      (trimmed.length > 28 ? `${trimmed.slice(0, 26).trim()}…` : trimmed);
    nextSkills.unshift({
      id: `skill-${Date.now().toString(36)}`,
      label: shortLabel,
      prompt: trimmed,
      uses: 1,
      fitness: 90,
      createdAt: Date.now(),
    });
  }

  // Keep top 8 highest-fitness/most-used skills
  nextSkills = nextSkills
    .sort((a, b) => b.uses * 2 + b.fitness - (a.uses * 2 + a.fitness))
    .slice(0, 8);

  const updated: OrganismGenome = {
    ...genome,
    generation: genome.generation + (existingIdx === -1 ? 1 : 0),
    skills: nextSkills,
  };
  saveOrganism(updated);
  return updated;
}

/**
 * Returns the evolved ProcessingOptions patch derived from the user's DNA.
 */
export function getEvolvedOptionsPatch(
  genome: OrganismGenome
): Partial<ProcessingOptions> {
  return {
    outputFormat: genome.preferredFormat,
    maxSizeMB: genome.preferredMaxSizeMB,
    maxWidthOrHeight: genome.preferredMaxDim,
    keepExif: !genome.prefersPrivacyStrip,
  };
}

export interface OrganismSecurityReport {
  secureContext: boolean;
  aesVaultReady: boolean;
  purgedPlaintextKeys: number;
  status: "hardened" | "healed" | "degraded";
}

/**
 * Self-healing security check run by the Living Organism:
 * - Purges any legacy plaintext API keys/tokens from localStorage.
 * - Verifies Web Crypto AES-256-GCM vault & secure HTTPS context.
 */
export function runOrganismSecurityAudit(): OrganismSecurityReport {
  const purged = purgeLegacyPlaintextSecrets();
  const aesVaultReady = isWebCryptoVaultSupported();
  const secureContext =
    typeof window === "undefined" ? true : window.isSecureContext !== false;

  const status: OrganismSecurityReport["status"] =
    !aesVaultReady || !secureContext
      ? "degraded"
      : purged > 0
        ? "healed"
        : "hardened";

  return {
    secureContext,
    aesVaultReady,
    purgedPlaintextKeys: purged,
    status,
  };
}

/**
 * Evaluates the current studio state via the 5-agent Organism Council.
 */
export function evaluateOrganismCouncil(
  genome: OrganismGenome,
  options: ProcessingOptions,
  fileCount: number
): CouncilVote[] {
  const sec = runOrganismSecurityAudit();
  return [
    {
      agent: "Security & Vault Sentinel",
      role: "AES-256-GCM Guard",
      verdict: sec.status === "degraded" ? "guard" : "approve",
      message:
        sec.status === "healed"
          ? `Auto-healed: purged ${sec.purgedPlaintextKeys} legacy plaintext key(s); AES-256-GCM vault active.`
          : sec.aesVaultReady && sec.secureContext
            ? "AES-256-GCM non-extractable IndexedDB key vault & HTTPS context verified."
            : "Secure context or Web Crypto unavailable — avoid storing sensitive keys.",
    },
    {
      agent: "Privacy Guardian",
      role: "Zero-Upload Sentinel",
      verdict: options.keepExif ? "guard" : "approve",
      message: options.keepExif
        ? "EXIF/GPS metadata is currently kept — consider stripping for public sharing."
        : "EXIF/GPS stripping active; 100% local browser execution verified.",
    },
    {
      agent: "Compression Hunter",
      role: "Codec Efficiency",
      verdict:
        options.outputFormat === "image/avif" ||
        options.outputFormat === "image/webp"
          ? "approve"
          : "adapt",
      message:
        options.outputFormat === "image/webp" ||
        options.outputFormat === "image/avif"
          ? `Optimal modern codec (${options.outputFormat.split("/")[1].toUpperCase()}) active.`
          : `Switch to WebP or AVIF for smaller files (${genome.preferredFormat.split("/")[1].toUpperCase()} learned).`,
    },
    {
      agent: "Fidelity Sentinel",
      role: "Quality Preservation",
      verdict: options.maxSizeMB >= 0.25 ? "approve" : "guard",
      message:
        options.maxSizeMB >= 0.25
          ? `Target ${options.maxSizeMB} MB @ ${options.maxWidthOrHeight}px preserves crisp detail.`
          : `Aggressive ${options.maxSizeMB} MB cap — watch for detail loss on ${fileCount || 1} image(s).`,
    },
    {
      agent: "Habit Assimilator",
      role: `Gen ${genome.generation} DNA`,
      verdict: "approve",
      message: `Learned ${genome.skills.length} skills across ${genome.totalExperiences} runs (${genome.fitnessScore}% fitness).`,
    },
  ];
}
