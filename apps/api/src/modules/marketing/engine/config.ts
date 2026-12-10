/** Modelos e limites do motor de marketing. Tudo configurável por ambiente. */
const number = (value: string | undefined, fallback: number) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 && value?.trim() ? parsed : fallback
}

export type Quality = 'low' | 'medium' | 'high'

export function marketingConfig(env: NodeJS.ProcessEnv = process.env) {
  const quality = env.MARKETING_IMAGE_QUALITY
  return {
    apiKey: env.OPENAI_API_KEY?.trim() || null,
    directionModel: env.MARKETING_DIRECTION_MODEL || 'gpt-6.1-terra',
    reviewModel: env.MARKETING_REVIEW_MODEL || 'gpt-6.1-terra',
    textModel: env.MARKETING_TEXT_MODEL || 'gpt-6-luna',
    imageModel: env.MARKETING_IMAGE_MODEL || 'gpt-image-2.6-sunburst',
    imageQuality: (['low', 'medium', 'high'].includes(quality ?? '')
      ? quality
      : 'medium') as Quality,
    globalDailyUsd: number(env.MARKETING_GLOBAL_DAILY_USD, 5),
    globalMonthlyUsd: number(env.MARKETING_GLOBAL_MONTHLY_USD, 30),
    clinicMonthlyUsd: number(env.MARKETING_CLINIC_MONTHLY_USD, 5),
    clinicMonthlyImages: number(env.MARKETING_CLINIC_MONTHLY_IMAGES, 20),
    /** Novas tentativas automáticas quando a revisão reprova (nunca mais que 1). */
    maxAutoRetries: Math.min(1, number(env.MARKETING_MAX_AUTO_RETRIES, 1)),
  }
}

export type MarketingConfig = ReturnType<typeof marketingConfig>
