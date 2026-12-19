import { describe, expect, it } from "vitest";
import { createApp } from "../app/createApp";

// OpenAPI 스냅샷은 operation을 정렬해서 저장하므로 등록 순서 변화를 잡지 못한다.
// 라우트 등록 순서(= 실행 순서)를 따로 고정한다.
const listRouteTable = () =>
  createApp().routes.map((route) => `${route.method} ${route.path}`);

describe("route table", () => {
  it("keeps the registration order of routes and middleware", () => {
    expect(listRouteTable()).toMatchSnapshot();
  });

  it("registers at least one route", () => {
    expect(listRouteTable().length).toBeGreaterThan(0);
  });
});
