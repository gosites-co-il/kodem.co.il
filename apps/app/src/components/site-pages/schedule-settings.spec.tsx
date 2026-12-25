import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { SiteSourceView } from '@kodem/contracts';
import { ScheduleSettings } from './schedule-settings';

const source: SiteSourceView = {
  id: 's', kind: 'website', baseUrl: 'https://site.co.il/', host: 'site.co.il', lastCrawledAt: '2026-12-01T10:00:00Z',
  every: 'monthly', nextCrawlAt: '2027-01-15T10:00:00Z', crawl: null,
};
const select = () => screen.getByRole<HTMLSelectElement>('combobox', { name: 'site.co.il' });
afterEach(cleanup);

it('changes the schedule and shows the next date', () => {
  const onChange = jest.fn();
  render(<ScheduleSettings sources={[source]} available disabled={false} onChange={onChange} />);
  expect(select().value).toBe('monthly');
  expect(screen.getByText(/הסריקה הבאה: 15 בינואר/)).toBeTruthy();
  fireEvent.change(select(), { target: { value: 'weekly' } });
  expect(onChange).toHaveBeenCalledWith('s', 'weekly');
});

it('is closed on Free, and promises no date', () => {
  render(<ScheduleSettings sources={[source]} available={false} disabled={false} onChange={jest.fn()} />);
  expect(select().disabled).toBe(true);
  expect(screen.getByText('זמין בתוכניות בתשלום')).toBeTruthy();
  expect(screen.queryByText(/הסריקה הבאה/)).toBeNull();
});

it('waits for a first crawl', () => {
  const { container } = render(<ScheduleSettings sources={[{ ...source, lastCrawledAt: null }]} available disabled={false} onChange={jest.fn()} />);
  expect(container.textContent).toBe('');
});
