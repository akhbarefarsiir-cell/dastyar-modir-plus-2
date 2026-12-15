# Provenance of these `.proto` files

`ChannelSendMessage.proto`, `Request.proto`, `Response.proto`,
`Global.proto`, `Error.proto`, `GroupChangeMemberRights.proto` (the
last only because `Global.proto` imports it), and `FileUploadOption.proto`/
`FileUploadInit.proto`/`FileUpload.proto`/`FileUploadStatus.proto` (the
chunked file-upload flow behind photo/video sending) were copied verbatim
from iGap's own public reference documentation repository:

https://github.com/KianIranian-STDG/iGap-API
(`app/assets/proto/`)

That repository is licensed **AGPL-3.0** (see its own `LICENSE` file).
These are schema/interface definitions — no executable logic — needed to
serialize/deserialize requests to iGap's own public Bot API, the same way
any client of a documented wire protocol needs the protocol's schema. The
`*_pb2.py` files alongside them are `protoc`-generated Python bindings
compiled from these `.proto` sources (via `grpc_tools.protoc`).

**This project does not carry a LICENSE file of its own** (no repository
root `LICENSE`/`LICENSE.md` was found), so its overall licensing terms
are undetermined either way. Whether including AGPL-3.0-licensed schema
files here has any copyleft implication for the rest of this codebase is
a real question — genuinely worth a legal read specific to this
project's actual distribution model, not something to assume away.

**History**: an earlier revision of this integration replaced these files
with an independently hand-written minimal `.proto` (only the
`ChannelSendMessage` fields `docs.igap.net`'s own pasted pages describe)
specifically to avoid this question, after the platform owner instructed
that GitHub-sourced material not be used as the basis for this feature.
That constraint was later relaxed: once formatting (`TextSigns`) and
media support were requested, and it became clear iGap's own docs site
doesn't publicly document either, the platform owner explicitly approved
reusing this reference repository directly ("از هر کدوم که قابلیت
اجرایی دارن و در عمل بهتر هستن استفاده کن" — use whichever actually
works, in practice) with full knowledge of the AGPL-3.0 tradeoff above.
These files were restored on that basis. If that decision is later
reconsidered, the fix is the same as before: replace these with
independently hand-written `.proto` definitions covering only the fields
actually used, dropping whatever functionality (formatting/media) that
can't be sourced from `docs.igap.net` alone.

**The file-upload flow specifically**: `docs.igap.net` doesn't document
outbound media/attachment upload for bots at all — the only evidence for
how a bot uploads a file to reference in `ChannelSendMessage.attachment`
is this reference repo's general (non-bot-specific) 4-step chunked
protocol (`FileUploadOption`→`FileUploadInit`→`FileUpload`→
`FileUploadStatus`, actionIds 700-703). This WAS confirmed live against
the real bot API by the platform owner (actionId 700 returned a real,
correctly-decoding `FileUploadOptionResponse` for their bot token) before
the rest of this flow (701-703, and an actual IMAGE `ChannelSendMessage`
landing in a channel) was implemented — see `igap_client.py`'s module
docstring for exactly what is and isn't independently verified end-to-end.
