// @ts-check
//
// Official streaming-service logos for the Home service chip — the flag's
// counterpart. TMDb's provider list is the source, but it never changes between
// launches, so we hydrate instantly from AsyncStorage and refresh in the
// background. A module-level memo keeps it to one load per app session no matter
// how many screens ask.

import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchServiceLogos } from '../lib/tmdb';

const STORAGE_KEY = 'trova.serviceLogos.v1';
const SERVICE_LOGOS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** @type {Record<string, string> | null} */
let sharedLogos = null;
/** @type {Promise<Record<string, string> | null> | null} */
let inFlightPromise = null;

function fetchAndPersistServiceLogos() {
  if (inFlightPromise) return inFlightPromise;
  inFlightPromise = fetchServiceLogos()
    .then((fresh) => {
      if (fresh && Object.keys(fresh).length) {
        sharedLogos = fresh;
        AsyncStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ logos: fresh, fetchedAt: Date.now() }),
        ).catch(() => {});
        return fresh;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      inFlightPromise = null;
    });
  return inFlightPromise;
}

/**
 * @returns {Record<string, string>} service key → logo URL (empty until loaded)
 */
export function useServiceLogos() {
  const [logos, setLogos] = useState(sharedLogos || {});

  useEffect(() => {
    if (sharedLogos) return undefined;
    let alive = true;

    (async () => {
      let cacheFresh = false;
      // Cached copy paints the chip immediately on a warm start.
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (raw && alive) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            if (
              parsed.logos &&
              typeof parsed.logos === 'object' &&
              typeof parsed.fetchedAt === 'number'
            ) {
              if (Object.keys(parsed.logos).length > 0) {
                sharedLogos = parsed.logos;
                setLogos(parsed.logos);
                cacheFresh = Date.now() - parsed.fetchedAt < SERVICE_LOGOS_TTL_MS;
              }
            } else if (Object.keys(parsed).length > 0) {
              // Legacy flat object without timestamp: paint immediately, then refresh.
              sharedLogos = parsed;
              setLogos(parsed);
            }
          }
        }
      } catch {
        // A miss just means we wait for the network copy below.
      }

      if (cacheFresh) return;

      // Refresh from TMDb — fills a cold/expired cache, deduped across mounts.
      const fresh = await fetchAndPersistServiceLogos();
      if (alive && fresh) {
        setLogos(fresh);
      }
    })();

    return () => {
      alive = false;
    };
  }, []);

  return logos;
}
