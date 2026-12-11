// Temporary storage for AI images so the GitHub runner can download them. One object per image.
export const IMAGE_ID_RE = /^[a-f0-9]{32}$/;
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

export class ImageStore {
  private storage: any;
  constructor(state: any) {
    this.storage = state.storage;
  }

  async fetch(request: Request): Promise<Response> {
    if (request.method === "PUT") {
      await this.storage.put("jpg", await request.arrayBuffer());
      await this.storage.setAlarm(Date.now() + KEEP_MS);
      return new Response("ok");
    }
    const data = await this.storage.get("jpg");
    if (!data) return new Response("Not found", { status: 404 });
    return new Response(data, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=86400" } });
  }

  async alarm(): Promise<void> {
    await this.storage.deleteAll();
  }
}
