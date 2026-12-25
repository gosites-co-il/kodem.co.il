'use client';

import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown, ChevronLeft, Minus } from 'lucide-react';
import { pagesOf, type TreeNode, type TreePage } from './build-page-tree';
import { STATE_LABELS, pageCountLabel } from './labels';

interface Row {
  node: TreeNode;
  level: number;
  position: number;
  siblings: number;
  parent: string | null;
  open: boolean;
}

type Checked = boolean | 'mixed';

export function PageTree({
  label,
  nodes,
  onOpen,
  selection,
  expandAll = false,
}: {
  label: string;
  nodes: TreeNode[];
  onOpen?: (page: TreePage) => void;
  selection?: { selected: Set<string>; onChange: (next: Set<string>) => void };
  expandAll?: boolean;
}) {
  /** Branches the person opened or closed; the others follow the node. */
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [current, setCurrent] = useState<string | null>(null);
  const elements = useRef(new Map<string, HTMLLIElement>());

  const rows = useMemo(() => {
    const visible: Row[] = [];
    const add = (siblings: TreeNode[], level: number, parent: string | null) =>
      siblings.forEach((node, index) => {
        const open = node.children.length > 0 && (expandAll || (toggled.get(node.key) ?? node.open ?? false));
        visible.push({ node, level, position: index + 1, siblings: siblings.length, parent, open });
        if (open) add(node.children, level + 1, node.key);
      });
    add(nodes, 1, null);
    return visible;
  }, [nodes, toggled, expandAll]);

  const checked = useMemo(() => {
    const states = new Map<string, Checked>();
    if (!selection) return states;
    const visit = (node: TreeNode): { all: number; on: number } => {
      const total = { all: node.page ? 1 : 0, on: node.page && selection.selected.has(node.page.key) ? 1 : 0 };
      for (const child of node.children) {
        const part = visit(child);
        total.all += part.all;
        total.on += part.on;
      }
      states.set(node.key, total.on === 0 ? false : total.on === total.all ? true : 'mixed');
      return total;
    };
    nodes.forEach(visit);
    return states;
  }, [nodes, selection]);

  const focusable = rows.some((row) => row.node.key === current) ? current : rows[0]?.node.key;

  function focusRow(row: Row | undefined) {
    if (!row) return;
    setCurrent(row.node.key);
    elements.current.get(row.node.key)?.focus();
  }

  function setOpen(row: Row, open: boolean) {
    setToggled((before) => new Map(before).set(row.node.key, open));
  }

  function select(node: TreeNode) {
    if (!selection) return;
    const next = new Set(selection.selected);
    const add = checked.get(node.key) !== true;
    for (const page of pagesOf([node])) {
      if (add) next.add(page.key);
      else next.delete(page.key);
    }
    selection.onChange(next);
  }

  function activate(row: Row) {
    if (selection) select(row.node);
    else if (row.node.page && onOpen) onOpen(row.node.page);
    else if (row.node.children.length) setOpen(row, !row.open);
  }

  function onKeyDown(event: KeyboardEvent, index: number) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const row = rows[index];
    const actions: Record<string, () => void> = {
      ArrowDown: () => focusRow(rows[index + 1]),
      ArrowUp: () => focusRow(rows[index - 1]),
      Home: () => focusRow(rows[0]),
      End: () => focusRow(rows[rows.length - 1]),
      // Right to left: a branch opens to the left.
      ArrowLeft: () => {
        if (row.open) focusRow(rows[index + 1]);
        else if (row.node.children.length) setOpen(row, true);
      },
      ArrowRight: () => {
        if (row.open && !expandAll) setOpen(row, false);
        else focusRow(rows.find((other) => other.node.key === row.parent));
      },
      Enter: () => activate(row),
      ' ': () => activate(row),
    };
    const action = actions[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  }

  return (
    <ul role="tree" aria-label={label} aria-multiselectable={selection ? true : undefined} className="text-sm">
      {rows.map((row, index) => {
        const { node } = row;
        const branch = node.children.length > 0;
        const state = checked.get(node.key);
        const issue = !row.open && node.hasIssue;
        const Chevron = row.open ? ChevronDown : ChevronLeft;
        const described = [
          node.label,
          node.page?.note,
          node.page?.state && STATE_LABELS[node.page.state],
          issue && 'יש שינויים',
          branch && pageCountLabel(node.pageCount),
        ];
        return (
          <li
            key={node.key}
            ref={(element) => {
              if (element) elements.current.set(node.key, element);
              else elements.current.delete(node.key);
            }}
            role="treeitem"
            aria-label={described.filter(Boolean).join(', ')}
            aria-level={row.level}
            aria-posinset={row.position}
            aria-setsize={row.siblings}
            aria-expanded={branch ? row.open : undefined}
            aria-checked={selection ? state : undefined}
            aria-selected={selection ? undefined : false}
            tabIndex={node.key === focusable ? 0 : -1}
            onFocus={() => setCurrent(node.key)}
            onKeyDown={(event) => onKeyDown(event, index)}
            onClick={(event) => {
              const onArrow = event.target instanceof Element && event.target.closest('[data-arrow]');
              if (!branch || !onArrow) activate(row);
              else if (!expandAll) setOpen(row, !row.open);
            }}
            style={{ paddingInlineStart: `${(row.level - 1) * 1.25 + 0.25}rem` }}
            className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md pe-2 [contain-intrinsic-height:2.5rem] [content-visibility:auto] hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span data-arrow className="flex size-8 shrink-0 items-center justify-center">
              {branch ? <Chevron className="size-4 text-muted-foreground" aria-hidden /> : null}
            </span>
            {selection ? (
              <span
                aria-hidden
                className={`flex size-4 shrink-0 items-center justify-center rounded-sm border border-primary ${
                  state ? 'bg-primary text-primary-foreground' : ''
                }`}
              >
                {state === 'mixed' ? <Minus className="size-3" /> : state ? <Check className="size-3" /> : null}
              </span>
            ) : null}
            <span className="min-w-0 flex-1 truncate">
              <span className={node.page ? '' : 'font-medium'}>{node.label}</span>
              {node.page && node.path !== node.label ? (
                <span className="ms-2 hidden text-xs text-muted-foreground sm:inline">
                  <bdi dir="ltr">{node.path}</bdi>
                </span>
              ) : null}
            </span>
            {node.page?.note ? <span className="shrink-0 text-xs text-muted-foreground">{node.page.note}</span> : null}
            {branch ? <span className="shrink-0 text-xs text-muted-foreground">{pageCountLabel(node.pageCount)}</span> : null}
            {issue ? <span className="shrink-0 text-xs font-medium">יש שינויים</span> : null}
            {node.page?.state ? <StateLabel state={node.page.state} /> : null}
          </li>
        );
      })}
    </ul>
  );
}

function StateLabel({ state }: { state: NonNullable<TreePage['state']> }) {
  const tone = state === 'failed' ? 'text-destructive' : state === 'active' || state === 'absent' ? 'text-muted-foreground' : '';
  return <span className={`shrink-0 text-xs ${tone}`}>{STATE_LABELS[state]}</span>;
}
