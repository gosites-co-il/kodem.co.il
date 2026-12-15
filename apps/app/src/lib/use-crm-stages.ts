'use client';

import { useEffect, useState } from 'react';
import { DEFAULT_CRM_STAGES, crmStagesOrDefault, type CrmStage } from '@kodem/contracts';
import { api } from './api';

let cached: Promise<CrmStage[]> | null = null;

/** Load the workspace's CRM stages once per page load (defaults when unavailable). */
export function loadCrmStages(force = false): Promise<CrmStage[]> {
  if (!cached || force) {
    cached = api
      .getCrmSettings()
      .then((settings) => crmStagesOrDefault(settings.stages))
      .catch(() => {
        cached = null;
        return crmStagesOrDefault(DEFAULT_CRM_STAGES);
      });
  }
  return cached;
}

/** The workspace's CRM stages, starting from the defaults until loaded. */
export function useCrmStages(): CrmStage[] {
  const [stages, setStages] = useState<CrmStage[]>(() => crmStagesOrDefault(DEFAULT_CRM_STAGES));
  useEffect(() => {
    let cancelled = false;
    void loadCrmStages().then((next) => {
      if (!cancelled) setStages(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return stages;
}
