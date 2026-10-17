import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "@/lib/sentry/options";

// Sentry: server runtime (instrumentation.ts), только при NEXT_PUBLIC_SENTRY_DSN
Sentry.init(sentryOptions());
