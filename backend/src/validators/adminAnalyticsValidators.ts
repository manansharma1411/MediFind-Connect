import { z } from 'zod';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const ANALYTICS_PERIODS = ['7d', '30d', '90d', 'custom'] as const;
export type AnalyticsPeriod = (typeof ANALYTICS_PERIODS)[number];

export const adminAnalyticsQuerySchema = z
  .object({
    from: z
      .string()
      .trim()
      .regex(ISO_DATE_REGEX, 'from must be a valid YYYY-MM-DD date')
      .optional(),
    to: z
      .string()
      .trim()
      .regex(ISO_DATE_REGEX, 'to must be a valid YYYY-MM-DD date')
      .optional(),
    period: z.enum(ANALYTICS_PERIODS).default('30d'),
    city: z.string().trim().min(2).max(100).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.from && Number.isNaN(Date.parse(`${data.from}T00:00:00Z`))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['from'],
        message: 'from is not a valid calendar date.',
      });
    }
    if (data.to && Number.isNaN(Date.parse(`${data.to}T00:00:00Z`))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'to is not a valid calendar date.',
      });
    }
    if (data.from && data.to) {
      const fromMs = Date.parse(`${data.from}T00:00:00Z`);
      const toMs = Date.parse(`${data.to}T00:00:00Z`);
      if (fromMs > toMs) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['from'],
          message: 'from date must not be after to date.',
        });
      } else {
        const diffDays = Math.ceil((toMs - fromMs) / 86_400_000);
        if (diffDays > 365) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['to'],
            message: 'Date range cannot exceed 365 days.',
          });
        }
      }
    }
  });
