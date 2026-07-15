import type { AuthStyle } from "./types";

export interface ProviderPreset {
  id: string;
  name: string;
  baseUrl: string;
  authStyle: AuthStyle;
  description: string;
  logo: string | null;
  brandColor: string;
  apiFormat: string;
  suggestedModels: string[];
  extraHeaders?: Record<string, string>;
  protocols: Array<"chat" | "responses" | "messages" | "embeddings">;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "openai",
    name: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    authStyle: "bearer",
    description: "GPT, o-series, Responses va Embeddings.",
    logo: "/providers/openai.png",
    brandColor: "#10a37f",
    apiFormat: "Responses + Chat Completions",
    suggestedModels: ["gpt-5.4", "gpt-5.4-mini", "gpt-5.2", "gpt-5-mini", "gpt-4.1", "gpt-4.1-mini", "o3", "o4-mini"],
    protocols: ["chat", "responses", "embeddings"],
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    authStyle: "bearer",
    description: "Mot khoa cho nhieu model OpenAI-compatible.",
    logo: "/providers/openrouter.png",
    brandColor: "#f97316",
    apiFormat: "Chat Completions",
    suggestedModels: ["auto"],
    protocols: ["chat", "embeddings"],
  },
  {
    id: "anthropic",
    name: "Anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    authStyle: "x-api-key",
    description: "Claude Messages API truc tiep.",
    logo: "/providers/anthropic.png",
    brandColor: "#d97757",
    apiFormat: "Anthropic Messages",
    suggestedModels: ["claude-sonnet-4-20250514", "claude-opus-4-20250514", "claude-3-5-sonnet-20241022"],
    extraHeaders: { "anthropic-version": "2023-06-01" },
    protocols: ["messages"],
  },
  {
    id: "gemini",
    name: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    authStyle: "bearer",
    description: "Gemini qua lop OpenAI compatibility.",
    logo: "/providers/gemini.png",
    brandColor: "#4285f4",
    apiFormat: "Chat Completions",
    suggestedModels: ["gemini-3.1-pro-preview", "gemini-3.1-flash-lite-preview", "gemini-3-flash-preview", "gemini-2.5-pro", "gemini-2.5-flash"],
    protocols: ["chat", "embeddings"],
  },
  {
    id: "groq",
    name: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    authStyle: "bearer",
    description: "Inference OpenAI-compatible do tre thap.",
    logo: "/providers/groq.png",
    brandColor: "#f55036",
    apiFormat: "Chat Completions",
    suggestedModels: ["llama-3.3-70b-versatile", "meta-llama/llama-4-maverick-17b-128e-instruct", "qwen/qwen3-32b", "openai/gpt-oss-120b"],
    protocols: ["chat"],
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    baseUrl: "https://api.deepseek.com",
    authStyle: "bearer",
    description: "DeepSeek Chat va Reasoner.",
    logo: "/providers/deepseek.png",
    brandColor: "#4d6bfe",
    apiFormat: "Chat Completions",
    suggestedModels: ["deepseek-v4-pro", "deepseek-v4-flash", "deepseek-chat", "deepseek-reasoner"],
    protocols: ["chat"],
  },
  {
    id: "mistral",
    name: "Mistral AI",
    baseUrl: "https://api.mistral.ai/v1",
    authStyle: "bearer",
    description: "Chat va embeddings OpenAI-compatible.",
    logo: "/providers/mistral.png",
    brandColor: "#ff7000",
    apiFormat: "Chat Completions",
    suggestedModels: ["mistral-large-latest", "codestral-latest", "mistral-medium-latest"],
    protocols: ["chat", "embeddings"],
  },
  {
    id: "xai",
    name: "xAI",
    baseUrl: "https://api.x.ai/v1",
    authStyle: "bearer",
    description: "Grok qua API OpenAI-compatible.",
    logo: "/providers/xai.png",
    brandColor: "#1da1f2",
    apiFormat: "Chat Completions",
    suggestedModels: ["grok-4", "grok-4-fast-reasoning", "grok-code-fast-1", "grok-3"],
    protocols: ["chat"],
  },
  {
    id: "together",
    name: "Together AI",
    baseUrl: "https://api.together.xyz/v1",
    authStyle: "bearer",
    description: "Open models qua API OpenAI-compatible.",
    logo: "/providers/together.png",
    brandColor: "#0f6fff",
    apiFormat: "Chat Completions",
    suggestedModels: ["meta-llama/Llama-3.3-70B-Instruct-Turbo", "deepseek-ai/DeepSeek-R1", "Qwen/Qwen3-235B-A22B", "meta-llama/Llama-4-Maverick-17B-128E-Instruct-FP8"],
    protocols: ["chat", "embeddings"],
  },
  {
    id: "fireworks",
    name: "Fireworks AI",
    baseUrl: "https://api.fireworks.ai/inference/v1",
    authStyle: "bearer",
    description: "Inference OpenAI-compatible.",
    logo: "/providers/fireworks.png",
    brandColor: "#7b2ef2",
    apiFormat: "Chat Completions",
    suggestedModels: ["accounts/fireworks/models/deepseek-v3p1", "accounts/fireworks/models/llama-v3p3-70b-instruct", "accounts/fireworks/models/qwen3-235b-a22b"],
    protocols: ["chat", "embeddings"],
  },
  {
    id: "nvidia-nim",
    name: "NVIDIA NIM",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    authStyle: "bearer",
    description: "NVIDIA Inference Microservices cho AI models.",
    logo: "/providers/nvidia.svg",
    brandColor: "#76B900",
    apiFormat: "Chat Completions",
    suggestedModels: ["openai/gpt-oss-120b", "deepseek-ai/deepseek-v4-pro"],
    protocols: ["chat", "embeddings"],
  },
  {
    id: "cloudflare-workers-ai",
    name: "Cloudflare Workers AI",
    baseUrl: "https://api.cloudflare.com/client/v4/accounts/YOUR_ACCOUNT_ID/ai/v1",
    authStyle: "bearer",
    description: "Workers AI do Cloudflare cung cấp. Thay thế YOUR_ACCOUNT_ID bằng Account ID của bạn hoặc cấu hình URL riêng cho từng API Key.",
    logo: "/providers/cloudflare.png",
    brandColor: "#f38020",
    apiFormat: "Chat Completions",
    suggestedModels: ["@cf/meta/llama-3.3-70b-instruct", "@cf/deepseek-ai/deepseek-r1-distill-qwen-32b"],
    protocols: ["chat"],
  },
  {
    id: "custom",
    name: "Custom endpoint",
    baseUrl: "https://",
    authStyle: "bearer",
    description: "Endpoint OpenAI-compatible tuy chinh.",
    logo: null,
    brandColor: "#6b7679",
    apiFormat: "Tuy chinh",
    suggestedModels: [],
    protocols: ["chat", "responses", "embeddings"],
  },
];

export function getPreset(id: string): ProviderPreset {
  return PROVIDER_PRESETS.find((preset) => preset.id === id) ?? PROVIDER_PRESETS[PROVIDER_PRESETS.length - 1];
}

export type RouterProtocol = ProviderPreset["protocols"][number];

export function supportsProtocol(presetId: string, protocol: RouterProtocol): boolean {
  return getPreset(presetId).protocols.includes(protocol);
}
