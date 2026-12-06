import { getBuilderContext } from "@/lib/supabase/queries/builder";
import { getBrand } from "@/lib/brand-server";
import { newDocumentType } from "@/lib/documents/new-document-type";
import { DocumentBuilder } from "@/features/documents/builder/DocumentBuilder";
import type { BuilderState } from "@/features/documents/builder/state";

export default async function NewDocumentPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string }>;
}) {
  const [{ type }, ctx, brand] = await Promise.all([searchParams, getBuilderContext(), getBrand()]);
  const docType = newDocumentType(brand.key === "tyrecentre" || ctx.companies.length > 1, type);

  const initial: BuilderState = {
    docId: null,
    docType,
    status: "draft",
    amending: false,
    number: null,
    issueDate: null,
    customerId: null,
    revision: 0,
    lines: [],
    cars: [],
    activeCarId: null,
    docDiscountKind: null,
    docDiscountValue: 0,
    docDiscountReason: "",
    keepQuoteTogether: false,
    sectionConfig: ctx.templateConfig,
    customFields: [],
    comment: "",
    dirty: false,
    save: "idle",
    saveError: null,
  };

  return <DocumentBuilder key="new" ctx={ctx} initial={initial} />;
}
