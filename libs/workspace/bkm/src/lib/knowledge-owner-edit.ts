import type { BusinessKnowledge, KnowledgeValue } from '@kodem/contracts';
import { confirmValue, ownerValue } from './knowledge-edit';
import {
  KNOWLEDGE_LISTS,
  KNOWLEDGE_SINGLES,
  knowledgeKeys,
  listItemKey,
  type KnowledgeList,
} from './knowledge-merge';

const MAX_REMOVED = 500;

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Untouched values stay as stored, confirmed ones are verified, anything else is the owner's. */
function ownerItem<T>(
  stored: KnowledgeValue<T> | undefined,
  sent: KnowledgeValue<T>,
  now: string,
): KnowledgeValue<T> {
  if (!stored || !sameValue(stored.value, sent.value)) return ownerValue(sent.value, now);
  return sent.verified && !stored.verified ? confirmValue(stored, now) : stored;
}

/**
 * Save the knowledge as the owner left it. The sources come from what is
 * stored, never from the client. What the owner removed or renamed is
 * remembered, so the next sync does not bring it back.
 */
export function applyOwnerEdit(
  stored: BusinessKnowledge,
  sent: BusinessKnowledge,
  now = new Date().toISOString(),
): BusinessKnowledge {
  const single = <K extends (typeof KNOWLEDGE_SINGLES)[number]>(key: K) => {
    const value = sent[key] as KnowledgeValue<unknown> | undefined;
    return value ? { [key]: ownerItem(stored[key] as KnowledgeValue<unknown> | undefined, value, now) } : {};
  };
  const list = <K extends KnowledgeList>(key: K): BusinessKnowledge[K] => {
    type Item = KnowledgeValue<unknown>;
    const before = new Map((stored[key] as Item[]).map((item) => [listItemKey(key, item.value), item]));
    const after = new Map<string, Item>();
    for (const item of sent[key] as Item[]) {
      const id = listItemKey(key, item.value);
      after.set(id, ownerItem(before.get(id), item, now));
    }
    return [...after.values()] as BusinessKnowledge[K];
  };

  const next: BusinessKnowledge = {
    version: 1,
    ...Object.assign({}, ...KNOWLEDGE_SINGLES.map(single)),
    ...(Object.fromEntries(KNOWLEDGE_LISTS.map((key) => [key, list(key)])) as Pick<BusinessKnowledge, KnowledgeList>),
    leadFields: stored.leadFields,
  };

  return rememberRemoved(stored, next);
}

/**
 * Save the knowledge the owner approved in onboarding. Unlike an edit, what
 * they did not touch keeps its source and stays unconfirmed.
 */
export function approveKnowledge(stored: BusinessKnowledge, approved: BusinessKnowledge): BusinessKnowledge {
  return rememberRemoved(stored, { ...approved, leadFields: stored.leadFields });
}

function rememberRemoved(stored: BusinessKnowledge, next: BusinessKnowledge): BusinessKnowledge {
  const { removed: _replaced, ...rest } = next;
  const present = knowledgeKeys(next);
  const removed = [...new Set([...(stored.removed ?? []), ...knowledgeKeys(stored)])]
    .filter((key) => !present.has(key))
    .slice(-MAX_REMOVED);
  return removed.length ? { ...rest, removed } : rest;
}
