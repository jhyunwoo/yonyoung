import { MCP_CLIENT_LIST_LIMIT } from "@yonyoung/contracts/mcp";
import { Alert } from "@/app/(dashboard)/_components/ui/alert";
import { Card, CardBody, CardHeader } from "@/app/(dashboard)/_components/ui/card";
import { PageContainer } from "@/app/(dashboard)/_components/ui/layout-parts";
import { PageHeader } from "@/app/(dashboard)/_components/ui/page-header";
import {
  getRoleFromSession,
  isPresidentOrVicePresidentRole,
} from "@/features/auth/model/auth-shared";
import { serverAuthGuard } from "@/features/auth/server/auth-guard";
import {
  getMcpClients,
  getMcpConnections,
  getMcpOverview,
} from "@/features/dashboard/server/admin-read-service";
import { McpAppActionsProvider } from "@/app/(dashboard)/dashboard/mcp/app-actions-provider";
import McpConnectionsClient from "@/app/(dashboard)/dashboard/mcp/connections-client";
import McpRegisteredClientsClient from "@/app/(dashboard)/dashboard/mcp/registered-clients-client";
import {
  ChatGptSection,
  ClaudeSection,
  ConnectorUrlSection,
  GUIDE_VERIFIED_ON,
  ToolListSection,
  TroubleshootingSection,
  UploadSection,
} from "@/app/(dashboard)/dashboard/mcp/mcp-guide-sections";

export const metadata = {
  title: "AI 연결 | 연영회 관리자",
};

export default async function McpGuidePage() {
  const session = await serverAuthGuard.requireAdminPageAccess();
  const [overview, connections, clients] = await Promise.all([
    getMcpOverview(),
    getMcpConnections(),
    isPresidentOrVicePresidentRole(getRoleFromSession(session)) ? getMcpClients() : null,
  ]);

  return (
    <PageContainer>
      <PageHeader
        eyebrow="AI 연결"
        title="Claude·ChatGPT에서 대시보드 쓰기"
        description="연영 MCP를 연결하면 대화로 활동을 만들고 멤버를 관리할 수 있습니다. 할 수 있는 일은 내 역할을 따릅니다."
      />

      {overview.ok ? (
        <>
          <ConnectorUrlSection serverUrl={overview.data.serverUrl} />
          <ClaudeSection serverUrl={overview.data.serverUrl} />
          <ChatGptSection />
          <UploadSection />
          <ToolListSection overview={overview.data} />
        </>
      ) : (
        <Alert tone="danger" title="연결 정보를 불러오지 못했습니다">
          {overview.error.message}
        </Alert>
      )}

      <McpAppActionsProvider>
        <Card>
          <CardHeader
            title="연결된 앱"
            description="휴대폰을 잃어버렸거나 더 쓰지 않는 연결은 여기서 바로 끊을 수 있습니다."
          />
          <CardBody>
            {connections.ok ? (
              <McpConnectionsClient connections={connections.data} />
            ) : (
              <Alert tone="danger">{connections.error.message}</Alert>
            )}
          </CardBody>
        </Card>

        {clients ? (
          <Card>
            <CardHeader
              title="등록된 앱"
              description="회장과 부회장에게만 보입니다. 앱 이름은 누구나 마음대로 정할 수 있으니 돌아갈 주소로 구별해 주세요."
            />
            <CardBody>
              {clients.ok ? (
                <>
                  {clients.data.length >= MCP_CLIENT_LIST_LIMIT ? (
                    <p className="text-caption text-ink-muted">
                      {`연결된 앱과 최근 등록된 앱 ${MCP_CLIENT_LIST_LIMIT}개까지만 보입니다.`}
                    </p>
                  ) : null}
                  <McpRegisteredClientsClient clients={clients.data} />
                </>
              ) : (
                <Alert tone="danger">{clients.error.message}</Alert>
              )}
            </CardBody>
          </Card>
        ) : null}
      </McpAppActionsProvider>

      <TroubleshootingSection />
      <p className="text-caption text-ink-muted">안내 내용 확인일: {GUIDE_VERIFIED_ON}</p>
    </PageContainer>
  );
}
