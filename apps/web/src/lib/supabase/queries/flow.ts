import { createClient } from "@/lib/supabase/server";
import { muDateTime } from "@/lib/mu-date";

// ─── The car's lifecycle, as the owner describes it ──────────────────────────
// Intake → Quote → Client signs → Job → Invoice. One resolver walks the chain
// from ANY anchor (a document or a job) via the real links: documents.intake,
// jobs.source_quote_id, documents.job_id — so every page can show the same
// five steps and where this car currently stands.

export interface FlowStep {
  key: "intake" | "quote" | "sign" | "job" | "invoice" | "certificate";
  label: string;
  state: "done" | "current" | "todo" | "declined";
  at: string | null;     // MU display timestamp
  detail: string | null; // e.g. "3 marks · 2 photos", "Signed — Anesh", plate
  href: string | null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function getDealFlow(input: { documentId?: string; jobId?: string }): Promise<FlowStep[] | null> {
  const sb = await createClient();

  const DOC_COLS = "id, doc_type, status, number, created_at, issued_at, intake, job_id, source_document_id, accepted_signature, vehicle_id, amount_paid, total_incl";
  const JOB_COLS = "id, status, created_at, scheduled_at, started_at, ready_at, delivered_at, source_quote_id, damage_markers, vehicle_id";

  // Every read here is a network round trip, and the chain below used to run them one after
  // another — six or seven in a row. Whatever can be asked before an earlier answer arrives is
  // asked with it; the rules for what counts are unchanged (see flow.test.ts).
  const docById = async (id: string): Promise<any> =>
    (await sb.from("documents").select(DOC_COLS).eq("id", id).maybeSingle()).data ?? null;
  const jobById = async (id: string): Promise<any> =>
    (await sb.from("jobs").select(JOB_COLS).eq("id", id).maybeSingle()).data ?? null;
  const latestLiveInvoice = async (column: "job_id" | "source_document_id", id: string): Promise<any> => {
    const { data } = await sb
      .from("documents")
      .select(DOC_COLS)
      .eq(column, id)
      .eq("doc_type", "invoice")
      .neq("status", "void")
      .order("created_at", { ascending: false })
      .limit(1);
    return (data ?? [])[0] ?? null;
  };
  const certificateOf = async (jobId: string): Promise<any> => {
    const { data } = await sb
      .from("certificates")
      .select("id, number, applied_at, expires_at")
      .eq("job_id", jobId)
      .order("applied_at", { ascending: false })
      .limit(1);
    return (data ?? [])[0] ?? null;
  };
  const plateOf = async (vehicleId: string): Promise<string | null> =>
    ((await sb.from("vehicles").select("plate").eq("id", vehicleId).maybeSingle()).data as any)?.plate ?? null;

  const [anchorDoc, anchorJob] = await Promise.all([
    input.documentId ? docById(input.documentId) : Promise.resolve(null),
    input.jobId ? jobById(input.jobId) : Promise.resolve(null),
  ]);
  if (input.documentId && !anchorDoc) return null;
  if (input.jobId && !anchorJob) return null;

  // The job's id is often known from the document before the job itself is read, so what hangs
  // off the job is asked while the job is still on its way. Those answers count only if the job
  // turns out to be there (an unreadable job has no invoice or certificate of its own).
  const jobIdHint: string | null = anchorJob?.id ?? anchorDoc?.job_id ?? null;
  const anchorIsQuote = anchorDoc?.doc_type === "quote";
  const anchorIsInvoice = anchorDoc?.doc_type === "invoice";

  // How many job cards this quotation produced. A visit that brought three cars produced
  // three, and the strip must say so rather than name one of them silently.
  let siblingJobs = 0;
  const resolveJob = async (): Promise<any> => {
    if (anchorJob) return anchorJob;
    if (!anchorDoc) return null;
    if (anchorDoc.job_id) return jobById(anchorDoc.job_id);
    if (anchorIsQuote) {
      // NOT maybeSingle: a quotation covering three cars produced three job cards, and
      // asking for one row back returned an error — the strip then showed no job at all
      // on exactly the documents that had the most work behind them. The first card is
      // the one documents.job_id would have named; the count says there are others.
      const { data } = await sb
        .from("jobs")
        .select(JOB_COLS)
        .eq("source_quote_id", anchorDoc.id)
        .order("created_at", { ascending: true });
      siblingJobs = (data ?? []).length;
      return (data ?? [])[0] ?? null;
    }
    return null;
  };

  const [job, quoteOfInvoice, invoiceOfJob, invoiceOfQuote, certOfJob] = await Promise.all([
    resolveJob(),
    // An invoice anchor names the quote it was raised from.
    anchorIsInvoice && anchorDoc.source_document_id ? docById(anchorDoc.source_document_id) : Promise.resolve(null),
    !anchorIsInvoice && jobIdHint ? latestLiveInvoice("job_id", jobIdHint) : Promise.resolve(null),
    anchorIsQuote ? latestLiveInvoice("source_document_id", anchorDoc.id) : Promise.resolve(null),
    jobIdHint ? certificateOf(jobIdHint) : Promise.resolve(null),
  ]);
  const jobIsHinted = !!job && job.id === jobIdHint;

  // Resolve the QUOTE.
  let quote: any = anchorIsQuote ? anchorDoc : null;
  if (!quote) {
    const quoteId = job?.source_quote_id ?? (anchorIsInvoice && anchorDoc.source_document_id ? anchorDoc.source_document_id : null);
    if (quoteId) {
      const data = quoteId === anchorDoc?.source_document_id && anchorIsInvoice ? quoteOfInvoice : await docById(quoteId);
      if (data && data.doc_type === "quote") quote = data;
    }
  }

  // What still depends on the quote or the job: the invoice, the certificate and the plate. A
  // plate that the job or the quote already names does not wait for the invoice.
  const vehicleIdEarly = job?.vehicle_id ?? quote?.vehicle_id ?? null;
  const resolveInvoice = async (): Promise<any> => {
    // Resolve the INVOICE (latest live one on the job, or the converted one).
    if (anchorIsInvoice) return anchorDoc;
    let invoice: any = null;
    if (job) invoice = jobIsHinted && !anchorIsInvoice ? invoiceOfJob : await latestLiveInvoice("job_id", job.id);
    if (!invoice && quote) invoice = quote.id === anchorDoc?.id && anchorIsQuote ? invoiceOfQuote : await latestLiveInvoice("source_document_id", quote.id);
    return invoice;
  };
  const [invoice, cert, plateEarly] = await Promise.all([
    resolveInvoice(),
    // Certificate — for ceramic work the journey ends here, not at the invoice.
    // certificates.job_id → jobs is a single FK (no embed ambiguity).
    job ? (jobIsHinted ? certOfJob : certificateOf(job.id)) : Promise.resolve(null),
    vehicleIdEarly ? plateOf(vehicleIdEarly) : Promise.resolve(null),
  ]);

  // Plate — the car this whole flow is about.
  const vehicleId = vehicleIdEarly ?? invoice?.vehicle_id ?? null;
  const plate: string | null = vehicleIdEarly ? plateEarly : vehicleId ? await plateOf(vehicleId) : null;

  // ── Assemble the five steps ────────────────────────────────────────────────
  const intakeObj = quote?.intake ?? null;
  const markerCount = Array.isArray(intakeObj?.markers) ? intakeObj.markers.length : 0;
  const photoCount = Array.isArray(intakeObj?.photos) ? intakeObj.photos.length : 0;
  const jobMarkers = Array.isArray(job?.damage_markers) ? job.damage_markers.length : 0;
  const intakeDone = !!intakeObj || jobMarkers > 0;

  const sig = quote?.accepted_signature ?? null;
  const quoteAccepted = quote?.status === "accepted" || !!job; // a job implies acceptance
  // declined AND expired are equally terminal - the DB refuses to bill either.
  const quoteDeclined = quote?.status === "declined" || quote?.status === "expired";
  const deadLabel = quote?.status === "expired" ? "Expired" : "Declined";

  const invoicePaid = invoice ? Number(invoice.amount_paid) >= Number(invoice.total_incl) && Number(invoice.total_incl) > 0 : false;

  const steps: FlowStep[] = [
    {
      key: "intake",
      label: "Intake",
      state: intakeDone ? "done" : "todo",
      at: intakeDone && quote ? muDateTime(quote.created_at) : null,
      detail: intakeDone
        ? intakeObj
          ? `${markerCount} mark${markerCount === 1 ? "" : "s"} · ${photoCount} photo${photoCount === 1 ? "" : "s"}`
          : `${jobMarkers} mark${jobMarkers === 1 ? "" : "s"}`
        : "Walk-in / no intake",
      href: quote && intakeObj ? `/sales/${quote.id}` : null,
    },
    {
      key: "quote",
      label: "Quote",
      state: quote ? "done" : "todo",
      at: quote ? muDateTime(quote.issued_at ?? quote.created_at) : null,
      detail: quote ? (quote.number ?? "Draft") : null,
      href: quote ? `/sales/${quote.id}` : null,
    },
    {
      key: "sign",
      label: "Client signs",
      state: quoteDeclined ? "declined" : sig || quoteAccepted ? "done" : "todo",
      at: sig?.at ? muDateTime(sig.at) : null,
      detail: quoteDeclined
        ? deadLabel
        : sig
          ? `Signed${sig.name ? ` — ${sig.name}` : ""}`
          : quoteAccepted
            ? "Accepted (no signature)"
            : quote?.status === "issued"
              ? "Awaiting client"
              : null,
      href: quote ? `/sales/${quote.id}` : null,
    },
    {
      key: "job",
      label: "Job",
      // Only a delivered job is "done"; scheduled/in-progress/ready = work underway = "current".
      state: job ? (job.status === "delivered" ? "done" : job.status === "cancelled" ? "declined" : "current") : "todo",
      at: job ? muDateTime(job.delivered_at ?? job.ready_at ?? job.started_at ?? job.created_at) : null,
      detail: job
        ? [
            { scheduled: "Scheduled", in_progress: "In progress", ready: "Ready", delivered: "Delivered", cancelled: "Cancelled" }[job.status as string] ?? job.status,
            // One card per car: name the count instead of one car's plate, which would
            // read as though the other two cars were not on the board.
            siblingJobs > 1 ? `${siblingJobs} cards, one per car` : plate,
          ].filter(Boolean).join(" · ")
        : plate,
      href: job ? `/jobs/${job.id}` : null,
    },
    {
      key: "invoice",
      label: "Invoice",
      state: invoice ? "done" : "todo",
      at: invoice ? muDateTime(invoice.issued_at ?? invoice.created_at) : null,
      detail: invoice ? [invoice.number ?? "Draft", invoicePaid ? "Paid" : invoice.number ? "Awaiting payment" : null].filter(Boolean).join(" · ") : null,
      href: invoice ? `/sales/${invoice.id}` : null,
    },
  ];

  // Goods over the counter never came in through intake and never go to a bay. Showing
  // those two steps greyed out on a products-only deal invites someone to go and
  // "complete" them, on a sale that has no car in it — and the first-todo rule below
  // would announce "Next step: Intake" for a customer who is buying two bottles of
  // sealant. A job of its own overrides this: if one exists, the steps are real.
  // Effective kind is coalesce(line_kind, products.kind, 'service') — same rule the
  // tablet and the database use.
  const kindSource = quote ?? invoice;
  if (kindSource && !job) {
    const { data: kindRows } = await sb
      .from("document_lines")
      .select("line_kind, products(kind)")
      .eq("document_id", (kindSource as { id: string }).id);
    // The generated types call the embedded to-one relation an array; the wire gives an
    // object. Normalise rather than trust either.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows = (kindRows ?? []) as any[];
    const productKind = (l: any) => (Array.isArray(l.products) ? l.products[0]?.kind : l.products?.kind) ?? null;
    const hasWork = rows.length === 0 || rows.some((l) => (l.line_kind ?? productKind(l) ?? "service") === "service");
    if (!hasWork) {
      for (const dead of ["intake", "job"] as const) {
        const i = steps.findIndex((s) => s.key === dead);
        if (i >= 0) steps.splice(i, 1);
      }
    }
  }

  // A certificate extends the journey to six steps — but only when one exists
  // (most work isn't ceramic; a permanent empty sixth step would be noise).
  if (cert) {
    steps.push({
      key: "certificate",
      label: "Certificate",
      state: "done",
      at: cert.applied_at ?? null,
      detail: [cert.number, cert.expires_at ? `valid to ${cert.expires_at}` : null].filter(Boolean).join(" · "),
      href: `/certificates`,
    });
  }

  // Mark where the car stands now: an active job already carries "current"; else
  // the first todo becomes current — but NOT when the quote was declined (a dead
  // deal has no "now", the declined step is terminal).
  // ...and NOT when an invoice already exists: a finished standalone sale must
  // not render "Next step: Intake" for steps that never applied to it.
  if (!quoteDeclined && !invoice && !steps.some((s) => s.state === "current")) {
    const firstTodo = steps.find((s) => s.state === "todo");
    if (firstTodo) firstTodo.state = "current";
  }

  return steps;
}
