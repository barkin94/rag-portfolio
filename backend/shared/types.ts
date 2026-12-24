export type Message = {
  role: "assistant" | "user";
  content: string;
};

export const TAG_SLUGS = {
  GeneralInfo: "general_info",
  Contact: "contact",
  WorkExperience: "work_experience",
  Skills: "skills",
  Education: "education",
  Projects: "projects",
  Achievements: "achievements",
} as const;

export type Tag = {
  _id: string;
  name: string;
  slug: string;
  description: string;
  createdAt: string;
  updatedAt: string;
};

export type ThreadSummary = {
  id: string;
  messageCount: number;
  preview: string;
  updatedAt: string;
};

export type CvSummary = {
  location: string;
  summary: string;
  workPreferences: string;
};

export type CvContact = {
  email: string;
  linkedin: string;
  github?: string | null;
};

export type CvExperience = {
  role: string;
  company: string;
  duration: string;
  location?: string | null;
  type?: string | null;
  bullets: string[];
};

export type CvSkills = {
  categories: Record<string, string[]>;
};

export type CvEducation = {
  degree: string;
  institution: string;
  location?: string | null;
  period?: string | null;
  details?: (string | null)[];
};

export type SyncStatusDoc = {
  _id: 'current';
  status: 'success' | 'failed' | 'pending';
  timestamp: Date;
  details: string;
};