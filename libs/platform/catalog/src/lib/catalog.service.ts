import type {
  IntegrationDefinition,
  IntegrationId,
  ModuleId,
  PricingPlan,
  PlatformModuleDefinition,
} from '@kodem/contracts';
import { PLATFORM_INTEGRATIONS, getIntegrationDefinition } from './integrations';
import { PLATFORM_MODULES, getModuleDefinition } from './modules';

export class CatalogService {
  listModules(): PlatformModuleDefinition[] {
    return [...PLATFORM_MODULES];
  }

  listIntegrations(): IntegrationDefinition[] {
    return [...PLATFORM_INTEGRATIONS];
  }

  getModule(moduleId: ModuleId): PlatformModuleDefinition | undefined {
    return getModuleDefinition(moduleId);
  }

  getIntegration(
    integrationId: IntegrationId,
  ): IntegrationDefinition | undefined {
    return getIntegrationDefinition(integrationId);
  }

  /** Catalog entries for the modules a plan includes. */
  modulesForPlan(plan: Pick<PricingPlan, 'modules'>): PlatformModuleDefinition[] {
    return PLATFORM_MODULES.filter((m) => plan.modules.includes(m.id));
  }

  availableIntegrations(): IntegrationDefinition[] {
    return PLATFORM_INTEGRATIONS.filter((i) => i.status === 'available');
  }
}
