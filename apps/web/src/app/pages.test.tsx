import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CreditsPage from './credits/page';
import ErrorPage from './error';
import NotFound from './not-found';
import SearchPage from './search/page';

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

describe('credits page', () => {
  it('credits the NTA the way its usage policy asks', () => {
    render(<CreditsPage />);

    expect(
      screen.getByRole('link', { name: 'National Transport Authority (NTA)' }),
    ).toHaveAttribute('href', 'https://www.nationaltransport.ie');
    expect(
      screen.getByText(
        /provided “as is” and the NTA is not responsible for any errors or inaccuracies/,
      ),
    ).toBeInTheDocument();
  });

  it('names the other sources and their licence', () => {
    render(<CreditsPage />);

    for (const name of ['Transport Infrastructure Ireland (TII)', 'OpenFreeMap', 'OpenStreetMap']) {
      expect(screen.getByRole('link', { name })).toBeInTheDocument();
    }
    expect(screen.getAllByRole('link', { name: 'CC BY 4.0' })).toHaveLength(2);
  });

  it('explains what happens to the data of the user, and leads back to the map', () => {
    render(<CreditsPage />);

    expect(screen.getByRole('heading', { name: 'Your privacy' })).toBeInTheDocument();
    expect(screen.getByText(/counts the requests from each IP address/)).toBeInTheDocument();
    expect(screen.getByText(/keeps the last times of each saved stop/)).toBeInTheDocument();
    expect(screen.getByText(/deletes all of this when it sends the notification/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to the map' })).toHaveAttribute('href', '/');
  });
});

describe('search page', () => {
  it('leads to the credits', () => {
    render(<SearchPage />);

    expect(screen.getByRole('link', { name: 'Credits and privacy' })).toHaveAttribute(
      'href',
      '/credits',
    );
  });
});
