import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ErrorPage from './error';
import NotFound from './not-found';

describe('error page', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs the error and offers to try again', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = new Error('Broken');
    const retry = vi.fn();
    render(<ErrorPage error={error} retry={retry} />);

    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument();
    expect(log).toHaveBeenCalledWith(error);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});

describe('page for an address that does not exist', () => {
  it('leads back to the map', () => {
    render(<NotFound />);

    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the map' })).toHaveAttribute('href', '/');
  });
});
