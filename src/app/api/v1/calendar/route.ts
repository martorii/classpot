import { calendarPath, createCalendarToken, getCalendarToken } from "@/core/calendar";
import { success } from "@/core/result";
import { apiResponse } from "@/lib/api";
import { appUrl } from "@/lib/app-url";

const link = (request: Request, token: string) => appUrl(new URL(request.url).origin) + calendarPath(token);

/** The person's private calendar link, or null if they haven't made one. */
export async function GET(request: Request) {
  return apiResponse(request, async (db, userId) => {
    const token = await getCalendarToken(db, userId);
    return success({ url: token ? link(request, token) : null });
  });
}

/** Makes a new link. Any earlier one stops working. */
export async function POST(request: Request) {
  return apiResponse(
    request,
    async (db) => {
      const created = await createCalendarToken(db, true);
      return created.ok ? success({ url: link(request, created.data) }) : created;
    },
    201,
  );
}
