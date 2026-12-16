import type { ModuleId, PlatformModuleDefinition } from '@kodem/contracts';


export const PLATFORM_MODULES: PlatformModuleDefinition[] = [
  {
    id: 'crm',
    name: 'CRM',
    description: 'Contacts, leads, and pipeline management',
    category: 'core',
  },
  {
    id: 'conversations',
    name: 'Conversations',
    description: 'Inbound conversations and lead intake across channels',
    category: 'core',
  },
  {
    id: 'knowledge',
    name: 'Knowledge',
    description: 'Business knowledge base and documents',
    category: 'core',
  },
  {
    id: 'insights',
    name: 'Insights',
    description: 'AI-powered business insights',
    category: 'intelligence',
  },
  {
    id: 'digital_card',
    name: 'Digital Card',
    description: 'Shareable digital business card',
    category: 'marketing',
  },
  {
    id: 'campaign_manager',
    name: 'Campaign Manager',
    description: 'Plan and run marketing campaigns',
    category: 'growth',
  },
  {
    id: 'automation',
    name: 'Automation',
    description: 'Workflow automation and rules',
    category: 'growth',
  },
  {
    id: 'external_ai',
    name: 'External AI',
    description: 'Bring your own AI providers',
    category: 'intelligence',
  },
];

export function getModuleDefinition(
  moduleId: ModuleId,
): PlatformModuleDefinition | undefined {
  return PLATFORM_MODULES.find((m) => m.id === moduleId);
}
