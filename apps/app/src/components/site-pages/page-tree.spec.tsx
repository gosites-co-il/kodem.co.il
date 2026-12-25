import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { buildPageTree, type TreePage } from './build-page-tree';
import { PageTree } from './page-tree';

const page = (path: string, more: Partial<TreePage> = {}): TreePage => ({ key: path, url: `https://site.co.il/${path}`, title: path, ...more });
const nodes = buildPageTree([page('about', { state: 'changed' }), page('services'), page('services/a', { state: 'failed' }), page('services/b')]);
const item = (name: RegExp) => screen.getByRole('treeitem', { name });
const names = () => screen.getAllByRole('treeitem').map((row) => row.getAttribute('aria-label'));
const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });

afterEach(cleanup);

describe('PageTree', () => {
  it('renders a tree, and nothing inside a closed branch', () => {
    render(<PageTree label="דפים" nodes={nodes} />);
    expect(screen.getByRole('tree', { name: 'דפים' })).toBeTruthy();
    expect(screen.getAllByRole('treeitem')).toHaveLength(2);
    expect(item(/^services,/).getAttribute('aria-expanded')).toBe('false');
    expect(item(/^services,/).getAttribute('aria-level')).toBe('1');
    expect(item(/^about/).hasAttribute('aria-expanded')).toBe(false);
  });

  it('writes the state as text, also for what a closed branch hides', () => {
    render(<PageTree label="דפים" nodes={nodes} />);
    expect(item(/^about/).textContent).toContain('השתנה');
    expect(item(/^services,/).textContent).toContain('יש שינויים');
    expect(item(/^services,/).textContent).toContain('2 דפים');
  });

  it('moves with the keyboard, right to left', () => {
    render(<PageTree label="דפים" nodes={nodes} />);
    act(() => item(/^about/).focus());
    press('ArrowDown');
    expect(document.activeElement).toBe(item(/^services,/));
    press('ArrowLeft');
    expect(item(/^services,/).getAttribute('aria-expanded')).toBe('true');
    expect(item(/services\/a/).getAttribute('aria-level')).toBe('2');
    press('ArrowLeft');
    expect(document.activeElement).toBe(item(/services\/a/));
    press('End');
    expect(document.activeElement).toBe(item(/services\/b/));
    press('ArrowRight');
    expect(document.activeElement).toBe(item(/^services,/));
    press('ArrowRight');
    expect(screen.getAllByRole('treeitem')).toHaveLength(2);
    press('Home');
    expect(document.activeElement).toBe(item(/^about/));
    press('ArrowUp');
    expect(document.activeElement).toBe(item(/^about/));
  });

  it('opens a page with a click or Enter', () => {
    const onOpen = jest.fn();
    render(<PageTree label="דפים" nodes={nodes} onOpen={onOpen} />);
    fireEvent.click(item(/^about/));
    act(() => item(/^services,/).focus());
    press('Enter');
    expect(onOpen.mock.calls.map(([opened]) => opened.key)).toEqual(['about', 'services']);
  });

  it('opens a branch by its arrow without opening its page', () => {
    const onOpen = jest.fn();
    render(<PageTree label="דפים" nodes={nodes} onOpen={onOpen} />);
    fireEvent.click(item(/^services,/).querySelector('svg') as SVGElement);
    expect(item(/^services,/).getAttribute('aria-expanded')).toBe('true');
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('shows text from the site literally', () => {
    const evil = '<img src=x onerror=alert(1)>';
    const { container } = render(<PageTree label="דפים" nodes={buildPageTree([page('x', { title: evil })])} />);
    expect(container.textContent).toContain(evil);
    expect(container.querySelector('img')).toBeNull();
  });

  it('selects a whole folder, and shows a part of it as mixed', () => {
    let current = new Set<string>();
    function Host() {
      const [selected, setSelected] = useState(new Set(['services/a']));
      current = selected;
      return <PageTree label="דפים" nodes={nodes} selection={{ selected, onChange: setSelected }} expandAll />;
    }
    render(<Host />);
    expect(names()).toHaveLength(4);
    const folder = () => item(/^services,/);
    expect(folder().getAttribute('aria-checked')).toBe('mixed');
    fireEvent.click(folder());
    expect([...current].sort()).toEqual(['services', 'services/a', 'services/b']);
    expect(folder().getAttribute('aria-checked')).toBe('true');
    act(() => folder().focus());
    press(' ');
    expect(current.size).toBe(0);
    expect(item(/^about/).getAttribute('aria-checked')).toBe('false');
  });
});
