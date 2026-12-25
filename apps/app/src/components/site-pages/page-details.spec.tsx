import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { api } from '../../lib/api';
import { PageDetails } from './page-details';

jest.mock('../../lib/api', () => ({
  ...jest.requireActual('../../lib/api'),
  api: { getSitePage: jest.fn(), deleteSitePage: jest.fn() },
}));
const evil = '<img src=x onerror=alert(1)>';
const page = { key: 'k', pageId: 'p', url: 'https://site.co.il/a', title: 'דף', state: 'active' as const };

beforeEach(() => {
  jest.mocked(api.getSitePage).mockResolvedValue({ page: { text: evil, fetchedAt: '2026-12-01T10:00:00Z' } as never });
});
afterEach(cleanup);

it('shows the stored text literally, with a safe link to the page', async () => {
  render(<PageDetails page={page} canEdit onClose={jest.fn()} onDeleted={jest.fn()} />);
  expect(await screen.findByText(evil)).toBeTruthy();
  expect(document.querySelector('img')).toBeNull();
  expect(screen.getByRole('link').getAttribute('rel')).toBe('noopener noreferrer');
});

it('deletes only after a confirmation', async () => {
  const onDeleted = jest.fn();
  jest.mocked(api.deleteSitePage).mockResolvedValue(undefined);
  render(<PageDetails page={page} canEdit onClose={jest.fn()} onDeleted={onDeleted} />);
  fireEvent.click(await screen.findByRole('button', { name: 'מחיקת הדף' }));
  expect(screen.getByText('כל הגרסאות של הדף יימחקו, ואי אפשר לשחזר אותן.')).toBeTruthy();
  expect(api.deleteSitePage).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'מחיקה' }));
  await waitFor(() => expect(onDeleted).toHaveBeenCalled());
  expect(api.deleteSitePage).toHaveBeenCalledWith('p');
});

it('offers no deletion to someone who may not edit', async () => {
  render(<PageDetails page={page} canEdit={false} onClose={jest.fn()} onDeleted={jest.fn()} />);
  await screen.findByText(evil);
  expect(screen.queryByRole('button', { name: 'מחיקת הדף' })).toBeNull();
});
