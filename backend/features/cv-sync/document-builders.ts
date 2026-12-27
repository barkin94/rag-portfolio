import { Document } from 'langchain';
import type { ObjectId } from 'mongodb';
import { TAG_SLUGS } from '@/backend/shared/types';

export type TagIdResolver = (slug: string) => ObjectId;

export function createSummaryChunk(
  summary: { location: string; summary: string; workPreferences: string },
  resolveTagId: TagIdResolver
): Document {
  const source = 'resume - summary section';
  return new Document({
    pageContent: `Profile Summary

Location: ${summary.location}
Summary: ${summary.summary}
Work Preferences: ${summary.workPreferences}`,
    metadata: {
      tagIds: [resolveTagId(TAG_SLUGS.GeneralInfo)],
      source,
    },
  });
}

export function createContactChunk(
  contact: { email: string; linkedin: string; github?: string | null },
  resolveTagId: TagIdResolver
): Document {
  const source = 'resume - contact section';
  return new Document({
    pageContent: `Contact Information

Email: ${contact.email}
LinkedIn: ${contact.linkedin}`,
    metadata: {
      tagIds: [resolveTagId(TAG_SLUGS.Contact)],
      source,
    },
  });
}

export function createExperienceChunks(
  experience: Array<{ role: string; company: string; duration: string; location?: string | null; type?: string | null; bullets: string[] }>,
  resolveTagId: TagIdResolver
): Document[] {
  return experience.map((exp) => {
    const source = `resume - work experience - ${exp.company}`;
    return new Document({
      pageContent: `Work Experience - ${exp.company}

Role: ${exp.role}
Company: ${exp.company}
Duration: ${exp.duration}
Location: ${exp.location ?? ''}
Type: ${exp.type ?? ''}

Details:
${exp.bullets.map(b => `• ${b}`).join('\n')}`,
      metadata: {
        tagIds: [
          resolveTagId(TAG_SLUGS.WorkExperience),
          resolveTagId(TAG_SLUGS.Achievements),
        ],
        source,
      },
    });
  });
}

export function createSkillsChunk(
  skills: { categories: Record<string, string[]> },
  resolveTagId: TagIdResolver
): Document {
  const content = Object.entries(skills.categories)
    .map(([cat, techs]) => `${cat}: ${techs.join(', ')}`)
    .join('\n');

  const source = 'resume - skills section';
  return new Document({
    pageContent: `Skills

${content}`,
    metadata: {
      tagIds: [resolveTagId(TAG_SLUGS.Skills)],
      source,
    },
  });
}

export function createEducationChunks(
  education: Array<{ degree: string; institution: string; location?: string | null; period?: string | null }>,
  resolveTagId: TagIdResolver
): Document[] {
  return education.map((edu) => {
    const source = `resume - education - ${edu.institution}`;
    return new Document({
      pageContent: `Education - ${edu.institution}

${edu.degree}
${edu.institution}${edu.location ? `, ${edu.location}` : ''}
${edu.period ?? ''}`.trim(),
      metadata: {
        tagIds: [resolveTagId(TAG_SLUGS.Education)],
        source,
      },
    });
  });
}
