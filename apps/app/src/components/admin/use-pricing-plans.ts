import { useCallback, useEffect, useState } from 'react';
import { planDisplayName, type AdminPricingPlan, type PlanId } from '@kodem/contracts';
import { api } from '../../lib/api';

/** The stored price list, for plan pickers and plan names in the admin area. */
export function usePricingPlans() {
  const [plans, setPlans] = useState<AdminPricingPlan[]>([]);

  useEffect(() => {
    api
      .adminListPricing()
      .then((data) => setPlans(data.plans))
      .catch((err) => console.error('[admin] price list unavailable', err));
  }, []);

  const planName = useCallback(
    (id: PlanId) => plans.find((plan) => plan.id === id)?.name ?? planDisplayName(id),
    [plans],
  );

  /** Plans that can be assigned, plus the current one when it is not. */
  const planOptions = useCallback(
    (current: PlanId) => {
      const options = plans
        .filter((plan) => plan.active)
        .map((plan) => ({ value: plan.id, label: plan.name }));
      return options.some((option) => option.value === current)
        ? options
        : [{ value: current, label: planName(current) }, ...options];
    },
    [plans, planName],
  );

  return { planName, planOptions };
}
