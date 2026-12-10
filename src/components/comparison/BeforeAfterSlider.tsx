import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ReactCompareSlider,
  ReactCompareSliderImage,
  ReactCompareSliderHandle,
} from 'react-compare-slider';
import { ScanEye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { computeVisualDiff } from '@/lib/visualDiff';
import { cn } from '@/lib/utils';

interface BeforeAfterSliderProps {
  beforeSrc: string;
  afterSrc: string;
  beforeLabel?: string;
  afterLabel?: string;
  beforeSize?: number;
  afterSize?: number;
  className?: string;
}

const BeforeAfterSlider: React.FC<BeforeAfterSliderProps> = ({
  beforeSrc,
  afterSrc,
  beforeLabel,
  afterLabel,
  beforeSize,
  afterSize,
  className,
}) => {
  const { t } = useTranslation();
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [heatmapSrc, setHeatmapSrc] = useState<string | null>(null);
  const [fidelity, setFidelity] = useState<number | null>(null);

  useEffect(() => {
    if (!beforeSrc || !afterSrc) {
      setHeatmapSrc(null);
      setFidelity(null);
      return;
    }
    let cancelled = false;
    computeVisualDiff(beforeSrc, afterSrc)
      .then((res) => {
        if (!cancelled) {
          setHeatmapSrc(res.heatmapDataUrl);
          setFidelity(res.fidelityPercent);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHeatmapSrc(null);
          setFidelity(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [beforeSrc, afterSrc]);

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const getSavingsPercent = () => {
    if (beforeSize && afterSize && beforeSize > 0) {
      const savings = ((beforeSize - afterSize) / beforeSize) * 100;
      return savings > 0 ? savings.toFixed(1) : null;
    }
    return null;
  };

  const savings = getSavingsPercent();

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        {fidelity !== null && (
          <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-primary/10 text-primary tabular-nums">
            {t('comparison.fidelity', { percent: fidelity })}
          </span>
        )}
        {heatmapSrc && (
          <Button
            type="button"
            size="sm"
            variant={showHeatmap ? 'default' : 'outline'}
            className="h-7 text-xs ml-auto"
            onClick={() => setShowHeatmap((prev) => !prev)}
          >
            <ScanEye size={13} className="mr-1.5" aria-hidden="true" />
            {t('comparison.heatmap')}
          </Button>
        )}
      </div>

      <div className={cn('relative rounded-lg overflow-hidden', className)}>
        {showHeatmap && heatmapSrc ? (
          <img
            src={heatmapSrc}
            alt={t('comparison.heatmap')}
            className="w-full h-full object-contain bg-black"
          />
        ) : (
          <ReactCompareSlider
            itemOne={
              <ReactCompareSliderImage
                src={beforeSrc}
                alt={beforeLabel || t('comparison.before')}
                style={{ objectFit: 'contain' }}
              />
            }
            itemTwo={
              <ReactCompareSliderImage
                src={afterSrc}
                alt={afterLabel || t('comparison.after')}
                style={{ objectFit: 'contain' }}
              />
            }
            handle={
              <ReactCompareSliderHandle
                buttonStyle={{
                  backdropFilter: 'blur(4px)',
                  background: 'rgba(255, 255, 255, 0.8)',
                  border: '2px solid white',
                  boxShadow: '0 2px 10px rgba(0, 0, 0, 0.3)',
                }}
                linesStyle={{
                  width: 2,
                  background: 'white',
                  boxShadow: '0 0 4px rgba(0, 0, 0, 0.3)',
                }}
              />
            }
            className="h-full"
          />
        )}

        {/* Labels */}
        <div className="absolute top-3 left-3 bg-black/60 backdrop-blur-sm text-white px-3 py-1.5 rounded-md text-sm font-medium">
          <div>{beforeLabel || t('comparison.before')}</div>
          {beforeSize && (
            <div className="text-xs text-gray-300">{formatSize(beforeSize)}</div>
          )}
        </div>

        <div className="absolute top-3 right-3 bg-black/60 backdrop-blur-sm text-white px-3 py-1.5 rounded-md text-sm font-medium">
          <div>
            {showHeatmap
              ? t('comparison.heatmap')
              : afterLabel || t('comparison.after')}
          </div>
          {afterSize && (
            <div className="text-xs text-gray-300">{formatSize(afterSize)}</div>
          )}
        </div>

        {/* Savings badge */}
        {savings && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-green-500 text-white px-4 py-1.5 rounded-full text-sm font-semibold shadow-lg tabular-nums">
            {t('downloadResults.sizeSaved', { percent: savings })}
          </div>
        )}
      </div>
    </div>
  );
};

export default BeforeAfterSlider;
