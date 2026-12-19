import { describe, expect, it, vi } from "vitest";
import { MCP_TOOL_CATALOG } from "@yonyoung/contracts/mcp";
import { isToolExposed } from "../features/mcp/exposure";
import type * as Policy from "../shared/authorization/policy";
import {
  IDs,
  createActivity,
  createActor,
  createDataServiceMock,
  createTestApp,
  expectErrorCode,
  fn,
} from "./test-helpers";

// 지금 역할 매트릭스에서는 activity:update가 있는 역할이 모두 activity:delete도 가져서 둘을 가려낼 수 없다.
// manager에게서 activity:delete만 뺀 매트릭스로, 세부 이미지 삭제가 활동 수정 권한을 보는지 고정한다.
vi.mock("../shared/authorization/policy", async (importOriginal) => {
  const actual = await importOriginal<typeof Policy>();
  return {
    ...actual,
    can: (...args: Parameters<typeof actual.can>) => {
      const [role, resource, action] = args;
      if (role === "manager" && resource === "activity" && action === "delete") {
        return false;
      }
      return actual.can(...args);
    },
  };
});

describe("활동 세부 이미지 삭제 권한", () => {
  it("활동 수정 권한만 있으면 세부 이미지를 삭제할 수 있다", async () => {
    const deleteActivityImage = fn(async () => true);
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      dataService: createDataServiceMock({
        getActivityById: async () => createActivity(),
        deleteActivityImage,
      }),
    });

    const response = await app.request(
      `/api/activities/${IDs.activity}/images/${IDs.activityImage}`,
      { method: "DELETE" },
    );

    expect(response.status).toBe(204);
    expect(deleteActivityImage).toHaveBeenCalledWith(
      IDs.activity,
      IDs.activityImage,
    );
  });

  it("활동 자체 삭제는 여전히 활동 삭제 권한이 필요하다", async () => {
    const deleteActivity = fn(async () => true);
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      dataService: createDataServiceMock({ deleteActivity }),
    });

    const response = await app.request(`/api/activities/${IDs.activity}`, {
      method: "DELETE",
    });

    expect(response.status).toBe(403);
    await expectErrorCode(response, "FORBIDDEN");
    expect(deleteActivity).not.toHaveBeenCalled();
  });

  it("MCP activity_image_delete 도구도 활동 수정 권한으로 노출한다", () => {
    const entry = MCP_TOOL_CATALOG.find(
      (tool) => tool.name === "activity_image_delete",
    )!;

    expect(isToolExposed(entry.exposure, "manager")).toBe(true);
  });
});
