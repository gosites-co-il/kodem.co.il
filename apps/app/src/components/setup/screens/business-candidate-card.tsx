'use client';

import { Globe, Link2 } from 'lucide-react';
import type {
  BusinessAsset,
  BusinessAssetType,
  BusinessCandidate,
  SetupSocialChannel,
} from '@kodem/contracts';
import { Skeleton } from '@kodem/design-system/components/ui/skeleton';
import { cn } from '@kodem/design-system/lib/utils';
import { SOCIAL_ICONS } from '../social-icons';

const SOCIAL_ASSET_TYPES: readonly SetupSocialChannel[] = [
  'facebook',
  'instagram',
  'tiktok',
  'google_business',
  'linkedin',
  'twitter',
];

function isSocialAssetType(
  type: BusinessAssetType,
): type is SetupSocialChannel {
  return (SOCIAL_ASSET_TYPES as readonly string[]).includes(type);
}

/** Icon for a search asset: brand icon for socials, globe for a website, generic link otherwise. */
export function BusinessAssetIcon({
  type,
  className,
}: {
  type: BusinessAssetType;
  className?: string;
}) {
  if (isSocialAssetType(type)) {
    const Icon = SOCIAL_ICONS[type];
    return <Icon className={className} aria-hidden />;
  }
  if (type === 'website') {
    return <Globe className={className} aria-hidden />;
  }
  return <Link2 className={className} aria-hidden />;
}

function visibleAssetTypes(assets: BusinessAsset[]): BusinessAssetType[] {
  const types: BusinessAssetType[] = [];
  for (const asset of assets) {
    if (asset.confidence === 'low') continue;
    if (!types.includes(asset.type)) types.push(asset.type);
  }
  return types;
}

export function BusinessCandidateCard({
  candidate,
  disabled,
  onSelect,
}: {
  candidate: BusinessCandidate;
  disabled?: boolean;
  onSelect: (candidateId: string) => void;
}) {
  const meta = [candidate.category, candidate.city]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(' · ');
  const assetTypes = visibleAssetTypes(candidate.assets);

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onSelect(candidate.id)}
      className={cn(
        'w-full rounded-xl border border-border bg-background p-4 text-start transition-all',
        'hover:-translate-y-px hover:border-primary/50 hover:shadow-md',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        'disabled:pointer-events-none disabled:opacity-50',
      )}
    >
      <p className="font-bold text-foreground">{candidate.name}</p>
      {meta ? (
        <p className="mt-0.5 text-sm text-muted-foreground">{meta}</p>
      ) : null}
      {candidate.address ? (
        <p className="mt-0.5 text-sm text-muted-foreground">
          {candidate.address}
        </p>
      ) : null}
      {assetTypes.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-muted-foreground">
          {assetTypes.map((type) => (
            <BusinessAssetIcon key={type} type={type} className="size-4" />
          ))}
        </div>
      ) : null}
    </button>
  );
}

export function BusinessCandidateCardSkeleton() {
  return (
    <div className="w-full rounded-xl border border-border bg-background p-4">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="mt-2 h-3 w-28" />
      <Skeleton className="mt-2 h-3 w-52" />
      <div className="mt-3 flex gap-2">
        <Skeleton className="size-4 rounded-sm" />
        <Skeleton className="size-4 rounded-sm" />
        <Skeleton className="size-4 rounded-sm" />
      </div>
    </div>
  );
}
