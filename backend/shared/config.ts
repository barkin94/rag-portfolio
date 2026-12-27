import { z } from 'zod';

const BaseSchema = z.object({
  PORT: z.coerce.number().default(3000),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),

  TIMEOUT: z.coerce.number().default(60000),

  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),

  CONTEXT_TURNS: z.coerce.number().default(2),

  // Embedding Model Config (generic, provider-agnostic)
  EMBEDDING_API_KEY: z.string().min(1),
  EMBEDDING_MODEL: z.string().default("nvidia/nemotron-3.5-embed-1b"),
  EMBEDDING_BASE_URL: z.string().url().default("https://openrouter.ai/api/v1"),
  EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().optional(),

  MONGODB_ATLAS_INDEX_NAME: z.string().default("embeddings_index"),

  MONGODB_URI: z.string().url(),
  MONGODB_DBNAME: z.string().min(1),

  // Retrieval Config
  TAG_SEARCH_INDEX: z.string().min(1).default("tags_index"),
  TAG_SEARCH_MIN_SCORE: z.coerce.number().min(0).max(1).default(0.82),
  TAG_WEIGHT_BOOST: z.coerce.number().min(0).default(0.15),
  RETRIEVAL_K: z.coerce.number().int().min(1).default(6),
  LOG_RETRIEVED_CHUNKS: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),

  CONTACT_EMAIL: z.string().email(),

  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().min(1),
  SMTP_PASSWORD: z.string().min(1),

  FIREBASE_SERVICE_ACCOUNT_BASE64: z.string().default(""),
  FIREBASE_VAPID_KEY: z.string().min(1),

  ADMIN_PAGE_SECRET: z.string().min(1),

  MAINTENANCE_MODE: z.coerce.boolean().default(false),

  GOOGLE_SERVICE_ACCOUNT_JSON: z.string().default(""),
  GOOGLE_DOC_ID: z.string().default(""),

  RESUME_PARSER_AGENT_API_KEY: z.string().default(""),
  RESUME_PARSER_AGENT_MODEL: z.string().default(""),
  RESUME_PARSER_AGENT_BASE_URL: z.string().url().default("https://integrate.api.nvidia.com/v1"),
  RESUME_PARSER_AGENT_MAX_RETRIES: z.coerce.number().default(3),
  RESUME_PARSER_AGENT_TIMEOUT: z.coerce.number().default(60000),

  // Tag Extraction LLM Config (falls back to RESUME_PARSER_AGENT_* when unset)
  TAG_EXTRACTOR_API_KEY: z.string().optional(),
  TAG_EXTRACTOR_MODEL: z.string().optional(),
  TAG_EXTRACTOR_BASE_URL: z.string().url().optional(),
  TAG_EXTRACTOR_MAX_RETRIES: z.coerce.number().int().min(0).optional(),
  TAG_EXTRACTOR_TIMEOUT: z.coerce.number().int().positive().optional(),

  // Tag Extraction Matching Config
  TAG_DEDUPE_AUTO_MAP_SCORE: z.coerce.number().min(0).max(1).default(0.9),
  TAG_SIMILARITY_TOP_K: z.coerce.number().int().min(1).default(5),

  // Chat Agent LLM Config (generic, provider-agnostic)
  CHAT_AGENT_API_KEY: z.string().min(1),
  CHAT_AGENT_MODEL: z.string().default("openrouter/free"),
  CHAT_AGENT_TEMPERATURE: z.coerce.number().default(0.1),
  CHAT_AGENT_MAX_RETRIES: z.coerce.number().default(3),
  CHAT_AGENT_TIMEOUT: z.coerce.number().default(60000),
  CHAT_AGENT_BASE_URL: z.string().url().default("https://openrouter.ai/api/v1"),

  PROFILE_IMAGE_URL: z.string().url().optional(),
});


const configSchema = BaseSchema;

let config: z.infer<typeof configSchema>

try {
    config = configSchema.parse(process.env);
} catch (error) {
    if (error instanceof z.ZodError) {
        console.error("Environment Variable Validation Failed: " + JSON.stringify(error.flatten().fieldErrors));
    }

    process.exit(1);
}
export default config;