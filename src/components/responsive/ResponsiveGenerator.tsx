import React, { useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Download, Copy, Check, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { detectSubjectFocalPoint } from '@/lib/smartCrop';
import type { ResponsiveSize } from '@/types';

interface ResponsiveGeneratorProps {
  imageSrc: string;
  imageName: string;
  onDownload: (images: { name: string; data: string }[]) => void;
}

const DEFAULT_SIZES: ResponsiveSize[] = [
  { name: 'sm', width: 640, suffix: '-640w' },
  { name: 'md', width: 1024, suffix: '-1024w' },
  { name: 'lg', width: 1920, suffix: '-1920w' },
  { name: 'xl', width: 3840, suffix: '-3840w' },
];

const FAVICON_SPECS = [
  { name: 'favicon-16x16.png', width: 16, height: 16 },
  { name: 'favicon-32x32.png', width: 32, height: 32 },
  { name: 'apple-touch-icon.png', width: 180, height: 180 },
  { name: 'icon-192.png', width: 192, height: 192 },
  { name: 'icon-512.png', width: 512, height: 512 },
  { name: 'maskable-512.png', width: 512, height: 512, paddingRatio: 0.1 },
];

const SOCIAL_SPECS = [
  { name: 'og-1200x630.jpg', width: 1200, height: 630 },
  { name: 'instagram-square-1080x1080.jpg', width: 1080, height: 1080 },
  { name: 'story-1080x1920.jpg', width: 1080, height: 1920 },
];

type PackMode = 'responsive' | 'favicon' | 'social';

const ResponsiveGenerator: React.FC<ResponsiveGeneratorProps> = ({
  imageSrc,
  imageName,
  onDownload,
}) => {
  const { t } = useTranslation();
  const [mode, setMode] = useState<PackMode>('responsive');
  const [selectedSizes, setSelectedSizes] = useState<Set<string>>(
    new Set(DEFAULT_SIZES.map((s) => s.name))
  );
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [generatedImages, setGeneratedImages] = useState<
    { name: string; data: string; label: string; width: number }[]
  >([]);
  const [copied, setCopied] = useState(false);

  const toggleSize = (sizeName: string) => {
    setSelectedSizes((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(sizeName)) newSet.delete(sizeName);
      else newSet.add(sizeName);
      return newSet;
    });
  };

  const renderImage = useCallback(
    async (opts: {
      targetWidth: number;
      targetHeight?: number;
      mime: 'image/jpeg' | 'image/png';
      cover?: boolean;
      paddingRatio?: number;
    }): Promise<string> => {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';

        img.onload = async () => {
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Could not get canvas context'));
            return;
          }

          const outW = opts.targetHeight ? opts.targetWidth : Math.min(opts.targetWidth, img.width);
          const outH = opts.targetHeight ?? Math.round(img.height * (outW / img.width));

          canvas.width = outW;
          canvas.height = outH;
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';

          if (opts.cover && opts.targetHeight) {
            // Subject-aware framing using FaceDetector / Saliency focal point
            const focal = await detectSubjectFocalPoint(img);
            const scale = Math.max(outW / img.width, outH / img.height);
            const drawW = img.width * scale;
            const drawH = img.height * scale;
            const minX = outW - drawW;
            const minY = outH - drawH;
            const dx = Math.max(minX, Math.min(0, outW / 2 - drawW * focal.x));
            const dy = Math.max(minY, Math.min(0, outH / 2 - drawH * focal.y));
            ctx.drawImage(img, dx, dy, drawW, drawH);
          } else if (opts.paddingRatio && opts.targetHeight) {
            const pad = Math.round(outW * opts.paddingRatio);
            ctx.drawImage(img, pad, pad, outW - pad * 2, outH - pad * 2);
          } else {
            ctx.drawImage(img, 0, 0, outW, outH);
          }

          resolve(
            canvas.toDataURL(opts.mime, opts.mime === 'image/jpeg' ? 0.85 : undefined)
          );
        };

        img.onerror = () => reject(new Error('Failed to load image'));
        img.src = imageSrc;
      });
    },
    [imageSrc]
  );

  const generatePack = async () => {
    setIsGenerating(true);
    setProgress(0);
    setGeneratedImages([]);

    const results: { name: string; data: string; label: string; width: number }[] = [];
    const baseName = imageName.replace(/\.[^/.]+$/, '');

    try {
      if (mode === 'responsive') {
        const sizesToGenerate = DEFAULT_SIZES.filter((s) =>
          selectedSizes.has(s.name)
        );
        for (let i = 0; i < sizesToGenerate.length; i++) {
          const size = sizesToGenerate[i];
          const data = await renderImage({
            targetWidth: size.width,
            mime: 'image/jpeg',
          });
          results.push({
            name: `${baseName}${size.suffix}.jpg`,
            data,
            label: `${size.width}w`,
            width: size.width,
          });
          setProgress(((i + 1) / sizesToGenerate.length) * 100);
        }
      } else if (mode === 'favicon') {
        for (let i = 0; i < FAVICON_SPECS.length; i++) {
          const spec = FAVICON_SPECS[i];
          const data = await renderImage({
            targetWidth: spec.width,
            targetHeight: spec.height,
            mime: 'image/png',
            cover: true,
            paddingRatio: spec.paddingRatio,
          });
          results.push({
            name: spec.name,
            data,
            label: `${spec.width}×${spec.height}`,
            width: spec.width,
          });
          setProgress(((i + 1) / FAVICON_SPECS.length) * 100);
        }
      } else {
        for (let i = 0; i < SOCIAL_SPECS.length; i++) {
          const spec = SOCIAL_SPECS[i];
          const data = await renderImage({
            targetWidth: spec.width,
            targetHeight: spec.height,
            mime: 'image/jpeg',
            cover: true,
          });
          results.push({
            name: `${baseName}-${spec.name}`,
            data,
            label: `${spec.width}×${spec.height}`,
            width: spec.width,
          });
          setProgress(((i + 1) / SOCIAL_SPECS.length) * 100);
        }
      }
    } catch (error) {
      console.error('Error generating pack:', error);
    }

    setGeneratedImages(results);
    setIsGenerating(false);
  };

  const handleDownloadAll = () => {
    onDownload(
      generatedImages.map((img) => ({
        name: img.name,
        data: img.data,
      }))
    );
  };

  const generateSnippet = (): string => {
    if (mode === 'favicon') {
      return [
        '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />',
        '<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />',
        '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />',
      ].join('\n');
    }
    if (mode === 'social') {
      const baseName = imageName.replace(/\.[^/.]+$/, '');
      return [
        `<meta property="og:image" content="/${baseName}-og-1200x630.jpg" />`,
        '<meta property="og:image:width" content="1200" />',
        '<meta property="og:image:height" content="630" />',
      ].join('\n');
    }
    const srcset = generatedImages
      .map((img) => `${img.name} ${img.width}w`)
      .join(',\n  ');
    return `<img\n  src="${imageName}"\n  srcset="\n  ${srcset}\n  "\n  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"\n  alt=""\n/>`;
  };

  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(generateSnippet());
      setCopied(true);
      toast.success(t('toast.copySuccess'));
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t('toast.copyError'));
    }
  };

  return (
    <div className="space-y-4">
      <Tabs
        value={mode}
        onValueChange={(val) => {
          setMode(val as PackMode);
          setGeneratedImages([]);
        }}
      >
        <TabsList className="grid grid-cols-3 w-full">
          <TabsTrigger value="responsive">{t('responsive.tabResponsive')}</TabsTrigger>
          <TabsTrigger value="favicon">{t('responsive.tabFavicon')}</TabsTrigger>
          <TabsTrigger value="social">{t('responsive.tabSocial')}</TabsTrigger>
        </TabsList>

        <TabsContent value="responsive" className="space-y-2 pt-2">
          <label className="text-sm text-muted-foreground">
            {t('responsive.sizes')}
          </label>
          <div className="flex flex-wrap gap-3">
            {DEFAULT_SIZES.map((size) => (
              <label
                key={size.name}
                className="flex items-center gap-2 cursor-pointer"
              >
                <Checkbox
                  checked={selectedSizes.has(size.name)}
                  onCheckedChange={() => toggleSize(size.name)}
                />
                <span className="text-sm">
                  {size.width}px ({size.name})
                </span>
              </label>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="favicon" className="pt-2">
          <p className="text-xs text-muted-foreground">
            {t('responsive.faviconDesc')}
          </p>
        </TabsContent>

        <TabsContent value="social" className="pt-2">
          <p className="text-xs text-muted-foreground">
            {t('responsive.socialDesc')}
          </p>
        </TabsContent>
      </Tabs>

      <Button
        onClick={generatePack}
        disabled={
          isGenerating ||
          (mode === 'responsive' && selectedSizes.size === 0)
        }
        className="w-full"
      >
        {isGenerating ? (
          <>
            <Loader2 size={16} className="mr-2 animate-spin" aria-hidden="true" />
            {t('responsive.generating')}
          </>
        ) : (
          t('responsive.generate')
        )}
      </Button>

      {isGenerating && (
        <div className="space-y-2">
          <Progress value={progress} className="h-2" />
          <p className="text-xs text-muted-foreground text-center">
            {Math.round(progress)}%
          </p>
        </div>
      )}

      {generatedImages.length > 0 && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
            {generatedImages.map((img) => (
              <div key={img.name} className="space-y-1">
                <div className="aspect-video bg-muted rounded overflow-hidden">
                  <img
                    src={img.data}
                    alt={img.name}
                    className="w-full h-full object-cover"
                  />
                </div>
                <p className="text-xs text-center truncate" title={img.name}>
                  {img.label}
                </p>
              </div>
            ))}
          </div>

          <div className="flex gap-2">
            <Button onClick={handleDownloadAll} className="flex-1">
              <Download size={16} className="mr-2" aria-hidden="true" />
              {t('responsive.downloadAll')}
            </Button>
            <Button variant="outline" onClick={copySnippet}>
              {copied ? (
                <Check size={16} className="mr-2" aria-hidden="true" />
              ) : (
                <Copy size={16} className="mr-2" aria-hidden="true" />
              )}
              HTML
            </Button>
          </div>

          <p className="text-xs text-muted-foreground text-center">
            {t('responsive.srcsetHint')}
          </p>
        </div>
      )}
    </div>
  );
};

export default ResponsiveGenerator;
