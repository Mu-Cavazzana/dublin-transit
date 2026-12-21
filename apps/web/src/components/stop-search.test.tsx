import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isSearchable, SEARCH_DELAY_MS, StopSearch } from './stop-search';

const westmoreland = {
  id: '8220DB000319',
  code: '319',
  name: 'Westmoreland Street',
  lat: 53.34622,
  lon: -6.25929,
  isStation: false,
  luas: null,
};

function type(text: string) {
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search stops' }), {
    target: { value: text },
  });
}

/** Lets the debounce run and the mocked fetch settle. */
async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS);
  });
}

describe('StopSearch', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('lists matching stops as links to their page', async () => {
    fetchMock.mockResolvedValue(Response.json({ stops: [westmoreland], truncated: false }));
    render(<StopSearch />);

    type('westmoreland');
    await settle();

    const link = screen.getByRole('link', { name: /Westmoreland Street/ });
    expect(link).toHaveAttribute('href', '/stops/8220DB000319');
    expect(link).toHaveTextContent('Stop 319');
  });

  it('marks a Luas stop with its line', async () => {
    const ranelagh = {
      id: '8220GA00074',
      code: '998027',
      name: 'Ranelagh',
      lat: 53.326,
      lon: -6.256,
      isStation: true,
      luas: { code: 'RAN', line: 'green' },
    };
    fetchMock.mockResolvedValue(Response.json({ stops: [ranelagh], truncated: false }));
    render(<StopSearch />);

    type('ranelagh');
    await settle();

    expect(screen.getByRole('link', { name: /Ranelagh/ })).toHaveTextContent('Luas · Green line');
  });

  it('searches once, after the user stops typing', async () => {
    fetchMock.mockResolvedValue(Response.json({ stops: [], truncated: false }));
    render(<StopSearch />);

    type('we');
    type('wes');
    type('west');
    await settle();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('q=west');
  });

  it('says when nothing matches', async () => {
    fetchMock.mockResolvedValue(Response.json({ stops: [], truncated: false }));
    render(<StopSearch />);

    type('zzz');
    await settle();

    expect(screen.getByText('No stops match “zzz”.')).toBeInTheDocument();
  });

  it('shows an error when the API cannot be reached', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<StopSearch />);

    type('westmoreland');
    await settle();

    expect(screen.getByText(/Could not reach the server/)).toBeInTheDocument();
  });

  it('says when there are more matches than it lists', async () => {
    fetchMock.mockResolvedValue(Response.json({ stops: [westmoreland], truncated: true }));
    render(<StopSearch />);

    type('street');
    await settle();

    expect(screen.getByText('There are more matches. Type more of the name.')).toBeInTheDocument();
  });

  it('does not take more text than the API accepts', () => {
    render(<StopSearch />);

    expect(screen.getByRole('searchbox', { name: 'Search stops' })).toHaveAttribute(
      'maxlength',
      '100',
    );
  });

  it('does not search for a single letter', async () => {
    render(<StopSearch />);

    type('w');
    await settle();

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('isSearchable', () => {
  it.each([
    ['a stop number', '7', true],
    ['two letters', 'we', true],
    ['one letter', 'w', false],
    ['blank text', '   ', false],
  ])('%s → %s', (_label, query, expected) => {
    expect(isSearchable(query)).toBe(expected);
  });
});
