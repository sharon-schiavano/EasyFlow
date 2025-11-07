// File: src/pages/ExecutionDetail.tsx
// ------------------------------------------------------------
// Pagina di dettaglio di un'esecuzione workflow Conductor.
// Visualizza i dettagli runtime, i task, input/output e JSON.
// Integra layout Refine + Ant Design.
// ------------------------------------------------------------

import React, { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Card, Tabs, Table, Tag, Typography, Spin, message, Button } from "antd";
import { api } from "../lib/api";
import WorkflowExecutionDiagram from "./WorkflowExecutionDiagram";


const { Title, Text, Paragraph } = Typography;

const POLL_INTERVAL = 8000; // ms - refresh automatico per workflow in esecuzione

const ExecutionDetail: React.FC = () => {
  const { workflowId } = useParams();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  // ------------------------------------------------------------
  // FETCH dei dati da Conductor (GET /workflow/:workflowId)
  // ------------------------------------------------------------
  const fetchExecution = async () => {
    if (!workflowId) return;
    setLoading(true);
    try {
      const res = await api.get(`/workflow/${workflowId}`);
      setData(res.data);
    } catch (err: any) {
      console.error(err);
      message.error("Impossibile recuperare i dettagli del workflow");
    } finally {
      setLoading(false);
    }
  };

  // Primo caricamento
  useEffect(() => {
    fetchExecution();
  }, [workflowId]);

  // Refresh periodico se RUNNING
  useEffect(() => {
    if (data?.status === "RUNNING") {
      const interval = setInterval(fetchExecution, POLL_INTERVAL);
      return () => clearInterval(interval);
    }
  }, [data?.status]);

  // ------------------------------------------------------------
  // Colonne tabella TASKS
  // ------------------------------------------------------------
  const taskColumns = [
    {
      title: "Seq",
      dataIndex: "seq",
      render: (_: any, __: any, i: number) => i + 1,
      width: 60,
    },
    {
      title: "Task ID",
      dataIndex: "taskId",
      ellipsis: true,
      width: 220,
    },
    {
      title: "Reference Name",
      dataIndex: "referenceTaskName",
      width: 220,
    },
    {
      title: "Type",
      dataIndex: "taskType",
      width: 160,
    },
    {
      title: "Status",
      dataIndex: "status",
      render: (status: string) => (
        <Tag
          color={
            status === "COMPLETED"
              ? "green"
              : status === "FAILED"
              ? "red"
              : status === "IN_PROGRESS"
              ? "blue"
              : "default"
          }
        >
          {status}
        </Tag>
      ),
      width: 140,
    },
    {
      title: "Start",
      dataIndex: "startTime",
      render: (t: number) => (t ? new Date(t).toLocaleTimeString() : "-"),
      width: 160,
    },
    {
      title: "End",
      dataIndex: "endTime",
      render: (t: number) => (t ? new Date(t).toLocaleTimeString() : "-"),
      width: 160,
    },
  ];

  // ------------------------------------------------------------
  // Contenuti dei TAB
  // ------------------------------------------------------------
  const items = [
    {
      key: "diagram",
      label: "Diagram",
      children: (
        <WorkflowExecutionDiagram workflowId={workflowId!} />
      ),
    },    
    {
      key: "tasks",
      label: "Task List",
      children: (
        <Card>
          <Table
            rowKey="taskId"
            columns={taskColumns}
            dataSource={data?.tasks || []}
            pagination={false}
            bordered
            size="small"
          />
        </Card>
      ),
    },
    {
      key: "summary",
      label: "Summary",
      children: (
        <Card>
          <Paragraph>
            <strong>Workflow ID:</strong>{" "}
            <Text copyable style={{ color: "#555" }}>
              {data?.workflowId}
            </Text>
          </Paragraph>
          <Paragraph>
            <strong>Status:</strong>{" "}
            <Tag
              color={
                data?.status === "COMPLETED"
                  ? "green"
                  : data?.status === "FAILED"
                  ? "red"
                  : data?.status === "RUNNING"
                  ? "blue"
                  : "default"
              }
            >
              {data?.status}
            </Tag>
          </Paragraph>
          <Paragraph>
            <strong>Workflow Type:</strong> {data?.workflowType}
          </Paragraph>
          <Paragraph>
            <strong>Version:</strong> {data?.version}
          </Paragraph>
          <Paragraph>
            <strong>Start Time:</strong>{" "}
            {data?.createTime ? new Date(data.createTime).toLocaleString() : "-"}
          </Paragraph>
          <Paragraph>
            <strong>End Time:</strong>{" "}
            {data?.endTime ? new Date(data.endTime).toLocaleString() : "-"}
          </Paragraph>
          <Paragraph>
            <strong>Duration:</strong>{" "}
            {data?.createTime && data?.endTime
              ? ((data.endTime - data.createTime) / 1000).toFixed(1) + " s"
              : "-"}
          </Paragraph>
          <Button onClick={fetchExecution}>Aggiorna</Button>
        </Card>
      ),
    },
    {
      key: "io",
      label: "Workflow Input / Output",
      children: (
        <Card>
          <Title level={5}>Input</Title>
          <pre
            style={{
              background: "#fafafa",
              padding: 8,
              borderRadius: 4,
              maxHeight: 300,
              overflow: "auto",
            }}
          >
            {JSON.stringify(data?.input, null, 2)}
          </pre>
          <Title level={5}>Output</Title>
          <pre
            style={{
              background: "#fafafa",
              padding: 8,
              borderRadius: 4,
              maxHeight: 300,
              overflow: "auto",
            }}
          >
            {JSON.stringify(data?.output, null, 2)}
          </pre>
        </Card>
      ),
    },
    {
      key: "json",
      label: "JSON (Full)",
      children: (
        <Card>
          <pre
            style={{
              background: "#fafafa",
              padding: 8,
              borderRadius: 4,
              fontSize: 12,
              maxHeight: 500,
              overflow: "auto",
            }}
          >
            {JSON.stringify(data, null, 2)}
          </pre>
        </Card>
      ),
    },
  ];

  return (
    <Spin spinning={loading} tip="Caricamento...">
      <Card style={{ margin: 24 }}>
        <Title level={3}>Workflow Execution Detail</Title>
        <Text type="secondary">
          ID: <Text code>{workflowId}</Text>
        </Text>
        <Tabs
          defaultActiveKey="summary"
          items={items}
          style={{ marginTop: 16 }}
          destroyInactiveTabPane
        />
      </Card>
    </Spin>
  );
};

export default ExecutionDetail;
