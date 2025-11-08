import { Tabs, Table, Tag, Typography, Card } from "antd";
import { useParams } from "react-router-dom";
import { useShow } from "@refinedev/core";
import WorkflowExecutionDiagram from "./WorkflowExecutionDiagram";


const WorkflowExecutionDetail: React.FC = () => {
    const { id } = useParams<{ id: string }>();
    const { queryResult } = useShow();
    const { data, isLoading } = queryResult;
    const execution = data?.data || {};
  
    const taskColumns = [
      {
        title: "Seq",
        dataIndex: "seq",
        width: 80,
      },
      {
        title: "Task ID",
        dataIndex: "taskId",
        render: (id: string, record: any) => (
          <Typography.Link
            onClick={() => go({ to: `/executions/${record.workflowId}` })}
            style={{ cursor: "pointer" }}
          >
            {id}
          </Typography.Link>
        ),
      }
      ,
      {
        title: "Reference Name",
        dataIndex: "referenceTaskName",
      },
      {
        title: "Type",
        dataIndex: "taskType",
      },
      {
        title: "Status",
        dataIndex: "status",
        render: (status: string) => (
          <Tag color={status === "COMPLETED" ? "green" : "orange"}>{status}</Tag>
        ),
      },
      {
        title: "Start",
        dataIndex: "startTime",
        render: (time: number) =>
          new Date(time).toLocaleTimeString([], { hour12: false }),
      },
      {
        title: "End",
        dataIndex: "endTime",
        render: (time: number) =>
          new Date(time).toLocaleTimeString([], { hour12: false }),
      },
    ];
  
    return (
      <Card
        title={`Workflow Execution Detail`}
        extra={<span>ID: {id}</span>}
        style={{ margin: 24 }}
      >
        <Tabs defaultActiveKey="tasks" type="card">
          <Tabs.TabPane tab="Diagram" key="diagram">
            {/* In futuro qui metteremo WorkflowExecutionDiagram.tsx */}
            
          </Tabs.TabPane>
  
          <Tabs.TabPane tab="Task List" key="tasks">
            <Table
              rowKey="taskId"
              loading={isLoading}
              dataSource={execution.tasks || []}
              columns={taskColumns}
              pagination={false}
            />
          </Tabs.TabPane>
  
          <Tabs.TabPane tab="Summary" key="summary">
            <pre>{JSON.stringify(execution.summary, null, 2)}</pre>
          </Tabs.TabPane>
  
          <Tabs.TabPane tab="JSON (Full)" key="json">
            <pre style={{ maxHeight: 400, overflow: "auto" }}>
              {JSON.stringify(execution, null, 2)}
            </pre>
          </Tabs.TabPane>
        </Tabs>
      </Card>
    );
  };

function go(arg0: { to: string; }): void {
    throw new Error("Function not implemented.");
}
  