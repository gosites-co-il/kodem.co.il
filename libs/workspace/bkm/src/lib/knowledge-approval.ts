import type { BusinessKnowledge, KnowledgeValue, PendingFact, PriceItem, FaqItem, OpeningHours, PolicyItem } from '@kodem/contracts';
import { confirmValue, formatPrice } from './knowledge-edit';
import { KNOWLEDGE_LISTS, KNOWLEDGE_SINGLES, listItemKey, type KnowledgeList } from './knowledge-merge';

type Item = KnowledgeValue<unknown>;

/** Instructions are not a fact about the business. They are approved on their own. */
const FACT_SINGLES = ['openingHours', 'priceRange', 'targetAudience', 'tone'] as const;

function mapItems(
  knowledge: BusinessKnowledge,
  map: (id: string, item: Item) => Item | undefined,
): BusinessKnowledge {
  const singles = Object.fromEntries(
    KNOWLEDGE_SINGLES.map((key) => {
      const item = knowledge[key] as Item | undefined;
      return [key, item && map(key, item)];
    }).filter(([, item]) => item),
  );
  const lists = Object.fromEntries(
    KNOWLEDGE_LISTS.map((list) => [
      list,
      (knowledge[list] as Item[]).flatMap((item) => map(itemId(list, item), item) ?? []),
    ]),
  ) as Pick<BusinessKnowledge, KnowledgeList>;
  return {
    version: 1,
    ...singles,
    ...lists,
    leadFields: knowledge.leadFields,
    ...(knowledge.removed ? { removed: knowledge.removed } : {}),
  };
}

function itemId(list: KnowledgeList, item: Item): string {
  return `${list}:${listItemKey(list, item.value)}`;
}

/** Only what the owner approved: the agent answers customers from this. */
export function approvedKnowledge(knowledge: BusinessKnowledge): BusinessKnowledge {
  return mapItems(knowledge, (_id, item) => (item.verified ? item : undefined));
}

function factText(topic: PendingFact['topic'], value: unknown): string {
  switch (topic) {
    case 'openingHours':
      return (value as OpeningHours).text;
    case 'pricing': {
      const price = value as PriceItem;
      return [price.item, formatPrice(price)].filter(Boolean).join(': ');
    }
    case 'faqs': {
      const faq = value as FaqItem;
      return `${faq.question} ${faq.answer}`;
    }
    case 'policies':
      return (value as PolicyItem).text;
    default:
      return String(value);
  }
}

/** Facts the owner has not approved yet. */
export function pendingKnowledge(knowledge: BusinessKnowledge): PendingFact[] {
  const singles = FACT_SINGLES.flatMap((key): PendingFact[] => {
    const item = knowledge[key] as Item | undefined;
    const topic = key === 'priceRange' ? 'pricing' : key;
    const text = key === 'priceRange' ? String(item?.value) : undefined;
    return item && !item.verified ? [{ id: key, topic, text: text ?? factText(topic, item.value) }] : [];
  });
  const lists = KNOWLEDGE_LISTS.flatMap((list) =>
    (knowledge[list] as Item[])
      .filter((item) => !item.verified)
      .map((item): PendingFact => ({ id: itemId(list, item), topic: list, text: factText(list, item.value) })),
  );
  return [...singles, ...lists];
}

/** Approve the facts with these ids, as they are. */
export function confirmKnowledge(
  knowledge: BusinessKnowledge,
  ids: readonly string[],
  now = new Date().toISOString(),
): BusinessKnowledge {
  const chosen = new Set(ids);
  return mapItems(knowledge, (id, item) => (chosen.has(id) && !item.verified ? confirmValue(item, now) : item));
}
