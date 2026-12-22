import { ApplicationConfig, provideBrowserGlobalErrorListeners, provideZoneChangeDetection, APP_INITIALIZER } from '@angular/core';
import { provideRouter, withInMemoryScrolling } from '@angular/router';
import { routes } from './app.routes';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { providePrimeNG } from 'primeng/config';
import aura from '@primeuix/themes/aura';
import { initDynamicQuestionBank } from './features/test/data/test-question-bank';
import { initDynamicAlgorithmContent } from './features/practice/data/algorithm-content.loader';

const STARTUP_FETCH_TIMEOUT_MS = 3000;

function withStartupTimeout(initFn: () => Promise<void>, label: string): () => Promise<void> {
  return async () => {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    const timeout = new Promise<void>((resolve) => {
      timeoutId = setTimeout(() => {
        console.warn(
          `[startup] ${label} timed out after ${STARTUP_FETCH_TIMEOUT_MS}ms — continuing with static fallback.`,
        );
        resolve();
      }, STARTUP_FETCH_TIMEOUT_MS);
    });

    try {
      await Promise.race([
        initFn().catch((err) => {
          console.warn(`[startup] ${label} failed — continuing with static fallback.`, err);
        }),
        timeout,
      ]);
    } catch (err) {
      console.warn(`[startup] ${label} failed — continuing with static fallback.`, err);
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }
    }
  };
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(
      routes,
      withInMemoryScrolling({ anchorScrolling: 'enabled', scrollPositionRestoration: 'enabled' }),
    ),
    provideAnimationsAsync(),
    providePrimeNG({
      theme: {
        preset: aura,
      },
    }),
    {
      provide: APP_INITIALIZER,
      useFactory: () => withStartupTimeout(initDynamicQuestionBank, 'question-bank'),
      multi: true,
    },
    {
      provide: APP_INITIALIZER,
      useFactory: () => withStartupTimeout(initDynamicAlgorithmContent, 'algorithm-content'),
      multi: true,
    },
  ],
};
