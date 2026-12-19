import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createPageMetadata } from "@/features/seo/server/seo";
import { PAGE_SEO } from "@/features/seo/server/page-seo";

export const metadata: Metadata = createPageMetadata(PAGE_SEO.archive);

export default function ArchiveRootPage() {
  redirect("/archive/records");
}
