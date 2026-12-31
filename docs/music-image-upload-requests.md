# Music image upload request receipts

New callers must generate a UUID `upload_request_id` before submitting `image-upload` and retain the exact request payload, including the object revision. Query `music_query` action `image-upload-status` with `{ "upload_request_id": "<uuid>" }` after a timeout. This is actor- and scope-bound and requires normal music access.

Statuses: `processing` means the executor owns the database session lock; `interrupted` means that lock is free and no matching transaction can still commit; `pending_review` means the mutation was rolled back while a review candidate waits; `succeeded` means the mutation committed or the candidate was approved; `failed` means a recorded exception or review rejection. A short initial registration race can return `music.upload_request_not_found`; query again. Old requests without IDs cannot be classified by this mechanism.

Resubmit the identical original payload and UUID only after `interrupted`; it resumes under the same session lock. A duplicate of a live request returns its current status; a completed duplicate returns the receipt. Reuse of a UUID with a different payload is rejected. Do not retry a `failed` or `pending_review` operation as a new request without inspecting its result. The normal review and revision checks remain in force.

Receipts contain `normalize_ms`, `execution_ms` (includes normalization and the domain write), `review_ms` (local AI review only), and `total_ms`. Null means a stage was not reached or used. Exceptions record a sanitized exception type. If a database session is lost, an interrupted request remains safely recoverable; no elapsed-time threshold alone marks it interrupted.

The field is optional for existing clients for compatibility. Such legacy calls are not durable or idempotent; migrate callers to supply the UUID before relying on status lookup. Five previously uncertain requests have no such ID and cannot be retroactively classified.
