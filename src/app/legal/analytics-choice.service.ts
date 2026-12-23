import { Injectable, signal } from '@angular/core';
import { environment } from 'src/environments/environment';
import { firebaseConfig } from 'src/constants/firebaseConfigConstants';

type Choice = 'allow' | 'decline' | null;
const key = 'ud-analytics-v1';
const id = firebaseConfig.measurementId;
const browser = window as Window & { dataLayer?: unknown[] };

function stored(): Choice {
  try {
    const value = localStorage.getItem(key);
    return value === 'allow' || value === 'decline' ? value : null;
  } catch { return null; }
}

function tag(..._args: unknown[]) {
  (browser.dataLayer ??= []).push(arguments);
}

@Injectable({providedIn: 'root'})
export class AnalyticsChoice {
  readonly choice = signal<Choice>(stored());
  readonly saved = signal(true);
  private loaded = false;
  private page = '';

  constructor() {
    window.addEventListener('storage', e => {
      if (e.key === key || e.key === null) {
        this.choice.set(stored());
        this.apply();
      }
    });
    window.addEventListener('pageshow', e => {
      if (e.persisted) { this.choice.set(stored()); this.apply(); }
    });
    this.apply();
  }

  choose(value: Exclude<Choice, null>) {
    try { localStorage.setItem(key, value); this.saved.set(true); }
    catch { this.saved.set(false); }
    this.choice.set(value);
    this.apply();
  }

  navigation(url: string) {
    // Only measure the public section. Never forward query strings, story titles or record IDs.
    const section = url.split(/[?#]/)[0].split('/')[1] || 'home';
    this.page = /^(home|nature|culture|food|story|events|advertisements|details)$/.test(section) ? section : '';
    this.apply();
  }

  private apply() {
    if (!environment.production) return;
    const allowed = this.choice() === 'allow';
    Reflect.set(browser, 'ga-disable-' + id, !allowed || !this.page);
    if (!allowed) {
      if (this.loaded) tag('consent', 'update', {analytics_storage:'denied'});
      // Remove legacy and current GA cookies on both the host and the parent domain.
      try {
        for (const item of document.cookie.split(';')) {
          const name = item.trim().split('=')[0];
          if (!/^(_ga(?:_[A-Za-z0-9]+)?|_gid|_gat(?:_\w+)?)$/.test(name)) continue;
          for (const domain of new Set(['', location.hostname, location.hostname.replace(/^www\./, '')])) {
            document.cookie = name + '=; Max-Age=0; Path=/' + (domain ? '; Domain=' + domain : '');
          }
        }
      } catch { /* Cookies may be blocked. */ }
      return;
    }
    if (!this.page) return;
    if (!this.loaded) {
      this.loaded = true;
      tag('consent', 'default', {analytics_storage:'granted', ad_storage:'denied',
        ad_user_data:'denied', ad_personalization:'denied'});
      tag('js', new Date());
      tag('config', id, {send_page_view:false, allow_google_signals:false,
        allow_ad_personalization_signals:false, cookie_expires: 15552000, cookie_update:false,
        page_location:location.origin + '/' + this.page, page_referrer:'', page_title:this.page});
      const script = document.createElement('script');
      script.async = true;
      script.src = 'https://www.googletagmanager.com/gtag/js?id=' + id;
      document.head.appendChild(script);
    } else {
      tag('consent', 'update', {analytics_storage:'granted'});
    }
    tag('event', 'page_view', {send_to:id, page_location:location.origin + '/' + this.page,
      page_title:this.page, page_referrer:''});
  }
}
