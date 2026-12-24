import { createServerFn } from "@tanstack/react-start";
import { isSubmissionStatus, SUBMISSION_MOODS } from "@/lib/submissions";

async function submitDeps() {
  return import("@/lib/submissions.server");
}

async function adminDeps() {
  return import("@/lib/upload-queue.server");
}

export const getSubmitState = createServerFn({ method: "GET" }).handler(async () => {
  const { getPublicSubmitState } = await submitDeps();
  const state = await getPublicSubmitState();
  return { ...state, moods: [...SUBMISSION_MOODS] };
});

export const listPublishedGuests = createServerFn({ method: "GET" }).handler(async () => {
  const { listPublishedGuests: list } = await submitDeps();
  return { guests: await list() };
});

export const getAdminSubmissions = createServerFn({ method: "GET" }).handler(async () => {
  const { requireAdmin } = await adminDeps();
  await requireAdmin();
  const { listSubmissions, getSubmissionSettings } = await submitDeps();
  const [pending, approved, settings] = await Promise.all([
    listSubmissions("pending"),
    listSubmissions("approved"),
    getSubmissionSettings(),
  ]);
  return { pending, approved: approved.slice(0, 20), settings };
});

export const updateAdminSubmissionSettings = createServerFn({ method: "POST" })
  .validator((input: { mode?: unknown; inviteCode?: unknown }) => ({
    mode: input?.mode,
    inviteCode: input?.inviteCode,
  }))
  .handler(async ({ data }) => {
    const { requireAdmin } = await adminDeps();
    await requireAdmin();
    const { updateSubmissionSettings } = await submitDeps();
    const settings = await updateSubmissionSettings(data);
    return { settings };
  });

export const approveAdminSubmission = createServerFn({ method: "POST" })
  .validator((input: { id?: unknown; title?: unknown; artistName?: unknown; mood?: unknown; note?: unknown }) => ({
    id: input?.id,
    title: input?.title,
    artistName: input?.artistName,
    mood: input?.mood,
    note: input?.note,
  }))
  .handler(async ({ data }) => {
    const { requireAdmin } = await adminDeps();
    const admin = await requireAdmin();
    const { approveSubmission } = await submitDeps();
    const item = await approveSubmission(data.id, data, admin.email);
    return { item };
  });

export const rejectAdminSubmission = createServerFn({ method: "POST" })
  .validator((input: { id?: unknown }) => ({ id: input?.id }))
  .handler(async ({ data }) => {
    const { requireAdmin } = await adminDeps();
    await requireAdmin();
    const { rejectSubmission } = await submitDeps();
    return rejectSubmission(data.id);
  });

/** Status-filtered list kept for tests / future UI. */
export const listAdminSubmissionsByStatus = createServerFn({ method: "GET" })
  .validator((input: { status?: unknown } | undefined) => ({
    status: isSubmissionStatus(input?.status) ? input.status : "pending",
  }))
  .handler(async ({ data }) => {
    const { requireAdmin } = await adminDeps();
    await requireAdmin();
    const { listSubmissions } = await submitDeps();
    return { items: await listSubmissions(data.status) };
  });
