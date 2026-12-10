import React, { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Dna,
  Activity,
  ShieldCheck,
  Sparkles,
  RotateCcw,
  Play,
  Wand2,
} from "lucide-react";
import {
  evaluateOrganismCouncil,
  getEvolvedOptionsPatch,
  loadOrganism,
  resetOrganism,
  type OrganismGenome,
} from "@/lib/organism";
import type { ProcessingOptions } from "@/types";
import { toast } from "sonner";

interface OrganismHudModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: ProcessingOptions;
  fileCount: number;
  onApplyOptions: (patch: Partial<ProcessingOptions>) => void;
  onRunSkillPrompt: (prompt: string) => void;
  onOrganismChanged?: (genome: OrganismGenome) => void;
}

const OrganismHudModal: React.FC<OrganismHudModalProps> = ({
  open,
  onOpenChange,
  options,
  fileCount,
  onApplyOptions,
  onRunSkillPrompt,
  onOrganismChanged,
}) => {
  const [genome, setGenome] = useState<OrganismGenome>(() => loadOrganism());

  React.useEffect(() => {
    if (open) setGenome(loadOrganism());
  }, [open]);

  const council = evaluateOrganismCouncil(genome, options, fileCount);

  const handleApplyDna = () => {
    onApplyOptions(getEvolvedOptionsPatch(genome));
    toast.success(`Applied Gen ${genome.generation} evolved DNA settings`);
    onOpenChange(false);
  };

  const handleReset = () => {
    const fresh = resetOrganism();
    setGenome(fresh);
    onOrganismChanged?.(fresh);
    toast.info("Organism DNA reset to Gen 1");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Dna size={18} className="text-primary animate-pulse" aria-hidden="true" />
            ImageProx Living Organism · Gen {genome.generation}
          </DialogTitle>
          <DialogDescription>
            100% browser-only adaptive engine that learns your habits and assimilates reusable AI skills.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-xs">
          {/* Vital Signs */}
          <div className="grid grid-cols-3 gap-2">
            <div className="p-2.5 rounded-xl border bg-muted/30 text-center">
              <p className="text-[11px] text-muted-foreground">Generation</p>
              <p className="text-base font-bold text-primary tabular-nums">
                Gen {genome.generation}
              </p>
            </div>
            <div className="p-2.5 rounded-xl border bg-muted/30 text-center">
              <p className="text-[11px] text-muted-foreground">Fitness</p>
              <p className="text-base font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {genome.fitnessScore}%
              </p>
            </div>
            <div className="p-2.5 rounded-xl border bg-muted/30 text-center">
              <p className="text-[11px] text-muted-foreground">Skills</p>
              <p className="text-base font-bold tabular-nums">
                {genome.skills.length}
              </p>
            </div>
          </div>

          {/* Evolved DNA */}
          <div className="p-3 rounded-xl border bg-primary/5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold flex items-center gap-1.5">
                <Activity size={14} className="text-primary" aria-hidden="true" />
                Evolved User DNA
              </span>
              <Button
                type="button"
                size="sm"
                className="h-8 text-xs gap-1"
                onClick={handleApplyDna}
              >
                <Wand2 size={12} aria-hidden="true" />
                Apply DNA
              </Button>
            </div>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <span className="px-2 py-0.5 rounded-full bg-background border">
                Format: {genome.preferredFormat.split("/")[1].toUpperCase()}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-background border">
                Target: {genome.preferredMaxSizeMB} MB
              </span>
              <span className="px-2 py-0.5 rounded-full bg-background border">
                Max Dim: {genome.preferredMaxDim}px
              </span>
              <span className="px-2 py-0.5 rounded-full bg-background border">
                {genome.prefersPrivacyStrip ? "Strip EXIF" : "Keep EXIF"}
              </span>
            </div>
          </div>

          {/* 4-Agent Studio Council */}
          <div className="space-y-1.5">
            <p className="font-semibold flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-emerald-500" aria-hidden="true" />
              Multi-Agent Studio Council
            </p>
            <div className="space-y-1.5">
              {council.map((vote) => (
                <div
                  key={vote.agent}
                  className="p-2.5 rounded-lg border bg-card flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      {vote.agent}{" "}
                      <span className="text-[10px] text-muted-foreground">
                        · {vote.role}
                      </span>
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {vote.message}
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase shrink-0 ${
                      vote.verdict === "approve"
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                        : vote.verdict === "adapt"
                          ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                          : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {vote.verdict}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Auto-Assimilated Skills */}
          <div className="space-y-1.5">
            <p className="font-semibold flex items-center gap-1.5">
              <Sparkles size={14} className="text-primary" aria-hidden="true" />
              Assimilated AI Skills
            </p>
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {genome.skills.map((skill) => (
                <div
                  key={skill.id}
                  className="p-2 rounded-lg border bg-muted/20 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="font-medium truncate">{skill.label}</p>
                    <p className="text-[10px] text-muted-foreground truncate">
                      {skill.uses} uses · {skill.fitness}% fitness
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-[11px] gap-1 shrink-0"
                    onClick={() => {
                      onOpenChange(false);
                      onRunSkillPrompt(skill.prompt);
                    }}
                  >
                    <Play size={11} aria-hidden="true" />
                    Run
                  </Button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end pt-1 border-t">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-xs text-muted-foreground gap-1.5"
              onClick={handleReset}
            >
              <RotateCcw size={13} aria-hidden="true" />
              Reset Organism DNA
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default OrganismHudModal;
