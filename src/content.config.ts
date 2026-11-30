import { glob } from "astro/loaders";
import { defineCollection, z } from "astro:content";

const blogPosts = defineCollection({
  loader: glob({
    pattern: "**/*.mdx",
    base: "./src/content/blog-posts",
  }),
  schema: ({ image }) =>
    z
      .object({
        title: z.string(),
        slug: z.string(),
        summary: z.string(),
        author: z.string().optional(),
        categories: z.array(z.string()),
        coverImage: image().optional(),
        coverImageAlt: z.string().optional(),
        displayCoverImage: z.boolean().optional(),
        displaySummary: z.boolean().optional(),
        isFeatured: z.boolean().optional(),
        isDraft: z.boolean().optional(),
        // A private draft is built in production at its unguessable slug but stays
        // unlisted and noindexed. Its source lives in the gitignored private/ folder.
        isPrivate: z.boolean().optional(),
        createdAt: z.date(),
        updatedAt: z.date(),
      })
      .refine(
        (post) =>
          !post.isPrivate || (post.isDraft === true && post.slug.startsWith("private-")),
        { message: 'A private post needs isDraft: true and a slug starting with "private-"' },
      ),
});

const blogCategories = defineCollection({
  loader: glob({
    pattern: "**/*.yaml",
    base: "./src/content/blog-categories",
  }),
  schema: () =>
    z.object({
      name: z.string(),
      description: z.string().optional(),
    }),
});

export const collections = {
  blogPosts,
  blogCategories,
};
