import { Schema } from "effect";

export const OnboardingStatus = Schema.Struct({ completed: Schema.Boolean });
export type OnboardingStatus = typeof OnboardingStatus.Type;
