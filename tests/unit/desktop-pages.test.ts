import { describe, expect, it } from 'vitest';
import {
  renderHomePage,
  renderLoginPage,
  renderSettingsPage,
} from '../../apps/desktop/src/server/pages';

describe('desktop pages', () => {
  it('renders the chat shell with startup onboarding markup', () => {
    const page = renderHomePage({
      status: '<p data-testid="onboarding-status">ready</p>',
      panel: '<section data-testid="onboarding">setup</section>',
    });

    expect(page).toContain('<!doctype html>');
    expect(page).toContain('data-testid="chat-log"');
    expect(page).toContain('id="composer"');
    expect(page).toContain('data-testid="onboarding-status"');
    expect(page).toContain('data-testid="onboarding"');
    expect(page).toContain('/vendor/lenis.min.js');
    expect(page).toContain('data-testid="theme-switcher"');
    // The homepage notes where live reviews live.
    expect(page).toContain('data-testid="reviews-note"');
    expect(page).toContain('href="/settings#reviews"');
    expect(page).toContain('data-testid="settings-reviews-link"');
    // Pending approvals are a first-class human surface, polled read-only.
    expect(page).toContain('data-testid="approvals-panel"');
    expect(page).toContain('data-testid="approvals-list"');
    expect(page).toContain('data-testid="approvals-empty"');
    expect(page).toContain('data-testid="approvals-note"');
    expect(page).toContain("fetch('/api/approvals'");
    expect(page).toContain("fetch('/api/approvals/decide'");
    expect(page).toContain("data-testid', testId");
    expect(page).toContain("'approval-approve'");
    expect(page).toContain("'approval-deny'");
    expect(page).toContain('APPROVALS_POLL_MS = 5000');
    expect(page).toContain('can never approve its own request');
    expect(page).toContain('textContent');
  });

  it('renders and caches the login page', () => {
    const page = renderLoginPage();
    expect(renderLoginPage()).toBe(page);
    expect(page).toContain('<title>Zoveli AI — log in</title>');
    expect(page).toContain('data-testid="login-email"');
    expect(page).toContain('data-testid="login-code"');
    expect(page).toContain('/vendor/lenis.min.js');
    expect(page).toContain('data-testid="theme-switcher"');
  });

  it('renders and caches the settings reviews page', () => {
    const page = renderSettingsPage();
    expect(renderSettingsPage()).toBe(page);
    expect(page).toContain('<title>Zoveli AI — settings</title>');
    expect(page).toContain('id="reviews"');
    expect(page).toContain('data-testid="review-status"');
    expect(page).toContain('data-testid="review-message"');
    expect(page).toContain('data-testid="review-evidence"');
    expect(page).toContain('data-testid="review-findings"');
    expect(page).toContain('data-testid="review-refresh"');
    expect(page).toContain('data-testid="review-privacy"');
    expect(page).toContain('/api/reviews');
    expect(page).toContain('latest 200 tool calls');
    expect(page).toContain('data-testid="back-to-chat"');
    expect(page).toContain('data-testid="theme-switcher"');
    // Loading is not a health claim.
    expect(page).toContain('data-status="loading"');
    expect(page).not.toMatch(/id="review-status"[^>]*data-status="healthy"/);
  });
});
