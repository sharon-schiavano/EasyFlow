import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  Card,
  Descriptions,
  Tag,
  Typography,
  Button,
  Space,
  Spin,
  message,
  Tabs,
  Table,
  Alert,
  Drawer,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { 
  ArrowLeftOutlined, 
  ReloadOutlined, 
  CheckCircleOutlined, 
  CloseCircleOutlined 
} from "@ant-design/icons";
import dayjs from "dayjs";
import { api } from "../lib/api";
import type { ExecutionStatus } from "../ConductorRefineModule";
import TimelineTab from "../components/TimelineTab";

import WorkflowExecutionDiagram, {
  type WorkflowExecution,
  type Task,
} from "../components/WorkflowExecutionDiagram";

const { Title, Text } = Typography;

const StatusTag: React.FC<{ status: ExecutionStatus | string }> = ({
  status,
}) => {
  const colorMap: Record<string, string> = {
    COMPLETED: "green",
    COMPLETED_WITH_ERRORS: "orange",
    RUNNING: "blue",
    FAILED: "red",
    TERMINATED: "red",
    TIMED_OUT: "red",
    PAUSED: "orange",
    SCHEDULED: "cyan",
    IN_PROGRESS: "blue",
    CANCELED: "default",
  };
  return <Tag color={colorMap[status] || "default"}>{status}</Tag>;
};

const TaskListTab: React.FC<{
  tasks: Task[];
  onTaskClick?: (task: Task) => void;
}> = ({ tasks, onTaskClick }) => {
  const columns: ColumnsType<Task> = [
    {
      title: "Seq",
      dataIndex: "seq",
      width: 60,
      render: (v) => v ?? "-",
    },
    {
      title: "Task Name",
      dataIndex: "referenceTaskName",
      ellipsis: true,
      render: (text, record) => (
        <Button
          type="link"
          onClick={() => onTaskClick?.(record)}
          style={{ padding: 0 }}
        >
          {text}
        </Button>
      ),
    },
    {
      title: "Task Type",
      dataIndex: "taskType",
      width: 150,
    },
    {
      title: "Status",
      dataIndex: "status",
      width: 120,
      render: (status: string) => <StatusTag status={status} />,
    },
    {
      title: "Start Time",
      dataIndex: "startTime",
      width: 180,
      render: (v) => (v ? dayjs(v).format("YYYY-MM-DD HH:mm:ss") : "-"),
    },
    {
      title: "End Time",
      dataIndex: "endTime",
      width: 180,
      render: (v) => (v ? dayjs(v).format("YYYY-MM-DD HH:mm:ss") : "-"),
    },
  ];

  return (
    <Table
      columns={columns}
      dataSource={tasks}
      rowKey={(r) => r.taskId}
      pagination={{ pageSize: 20 }}
      bordered
      size="small"
    />
  );
};

const ExecutionDetailPage: React.FC = () => {
  const { workflowId } = useParams<{ workflowId: string }>();
  const navigate = useNavigate();
  const [execution, setExecution] = useState<WorkflowExecution | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  
  // Stato per il loading dell'azione di approvazione
  const [actionLoading, setActionLoading] = useState(false);

  // Ottieni l'URL base dell'API dalla configurazione di axios
  const conductorApiUrl = api.defaults.baseURL || "http://localhost:8080/api";

  const fetchExecution = async () => {
    if (!workflowId) return;

    setLoading(true);
    try {
      const { data } = await api.get(
        `/workflow/${encodeURIComponent(workflowId)}`,
      );
      setExecution(data);
    } catch (err: any) {
      message.error(
        err?.response?.data?.message || "Failed to fetch execution details",
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchExecution();
  }, [workflowId]);

  // --- NUOVA FUNZIONE: Gestione Azione Umana ---
  const handleHumanAction = async (action: "APPROVED" | "REJECTED") => {
    if (!selectedTask || !execution) return;

    setActionLoading(true);
    try {
      // Costruiamo il payload per aggiornare il task
      const payload = {
        workflowInstanceId: execution.workflowId,
        taskId: selectedTask.taskId,
        status: "COMPLETED", // Completiamo il task WAIT
        outputData: {
          approvalStatus: action, // sarà letto dal blocco DECISION successivo
          approver: "thesis_user_admin" // Opzionale: metadati utili
        }
      };

      // Chiamata API POST /tasks (Endpoint standard Conductor per aggiornare task)
      await api.post("/tasks", payload);
      
      message.success(`Task ${action === "APPROVED" ? "Approvato" : "Rifiutato"} con successo!`);
      
      // Chiudi il drawer e ricarica i dati per vedere il workflow avanzare
      setSelectedTask(null);
      fetchExecution();
      
    } catch (err: any) {
      console.error(err);
      message.error("Errore nell'aggiornamento del task: " + (err.response?.data?.message || err.message));
    } finally {
      setActionLoading(false);
    }
  };
  // ---------------------------------------------

  const formatDate = (date?: string | number) => {
    if (!date) return "-";
    return dayjs(typeof date === "number" ? date : date).format(
      "YYYY-MM-DD HH:mm:ss",
    );
  };

  const calculateDuration = (start?: string | number, end?: string | number) => {
    if (!start) return "-";
    const startMs = typeof start === "number" ? start : Date.parse(start);
    const endMs = end
      ? typeof end === "number"
        ? end
        : Date.parse(end)
      : Date.now();
    const duration = Math.max(0, endMs - startMs);

    const seconds = Math.floor(duration / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);

    if (hours > 0) return `${hours}h ${minutes % 60}m ${seconds % 60}s`;
    if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
    return `${seconds}s`;
  };

  if (loading && !execution) {
    return (
      <div style={{ textAlign: "center", padding: "50px" }}>
        <Spin size="large" />
      </div>
    );
  }

  if (!execution) {
    return (
      <Card>
        <Alert
          message="Execution Not Found"
          description="The requested workflow execution could not be found."
          type="warning"
          showIcon
        />
      </Card>
    );
  }

  // Logica per capire se mostrare i bottoni (WAIT/HUMAN task in stato IN_PROGRESS/SCHEDULED)
  const isHumanTask = selectedTask?.taskType === "WAIT" || selectedTask?.taskType === "HUMAN";
  const isPending = selectedTask?.status === "IN_PROGRESS" || selectedTask?.status === "SCHEDULED";
  const showActions = isHumanTask && isPending;

  return (
    <>
      <div style={{ padding: "24px" }}>
        <Space style={{ marginBottom: 16 }}>
          <Button
            icon={<ArrowLeftOutlined />}
            onClick={() => navigate("/executions")}
          >
            Back to Executions
          </Button>
          <Button
            icon={<ReloadOutlined />}
            onClick={fetchExecution}
            loading={loading}
          >
            Refresh
          </Button>
        </Space>

        <Card style={{ marginBottom: 16 }}>
          <Title level={4}>
            {execution.workflowType || execution.workflowName}{" "}
            <StatusTag status={execution.status} />
          </Title>
          <Text type="secondary">{execution.workflowId}</Text>
        </Card>

        {execution.reasonForIncompletion && (
          <Alert
            message="Failure Reason"
            description={execution.reasonForIncompletion}
            type="error"
            showIcon
            style={{ marginBottom: 16 }}
          />
        )}

        <Tabs
          defaultActiveKey="tasks"
          items={[
            {
              key: "tasks",
              label: "Tasks",
              children: (
                <Card>
                  <Tabs
                    defaultActiveKey="diagram"
                    items={[
                      {
                        key: "diagram",
                        label: "Diagram",
                        children: (
                          <WorkflowExecutionDiagram
                            execution={execution}
                            onNodeClick={setSelectedTask}
                            conductorApiUrl={conductorApiUrl}
                          />
                        ),
                      },
                      {
                        key: "tasklist",
                        label: "Task List",
                        children: (
                          <TaskListTab
                            tasks={execution.tasks || []}
                            onTaskClick={(task) => setSelectedTask(task)}
                          />
                        ),
                      },
                      {
                        key: "timeline",
                        label: "Timeline",
                        children: <TimelineTab tasks={execution.tasks || []} />,
                      },
                    ]}
                  />
                </Card>
              ),
            },
            {
              key: "summary",
              label: "Summary",
              children: (
                <Card>
                  <Descriptions bordered column={2}>
                    <Descriptions.Item label="Workflow ID" span={2}>
                      {execution.workflowId}
                    </Descriptions.Item>
                    <Descriptions.Item label="Workflow Name">
                      {execution.workflowName || execution.workflowType}
                    </Descriptions.Item>
                    <Descriptions.Item label="Version">
                      {execution.version}
                    </Descriptions.Item>
                    <Descriptions.Item label="Status">
                      <StatusTag status={execution.status} />
                    </Descriptions.Item>
                    <Descriptions.Item label="Owner App">
                      {execution.ownerApp || "-"}
                    </Descriptions.Item>
                    <Descriptions.Item label="Start Time">
                      {formatDate(execution.startTime)}
                    </Descriptions.Item>
                    <Descriptions.Item label="End Time">
                      {formatDate(execution.endTime)}
                    </Descriptions.Item>
                    <Descriptions.Item label="Duration">
                      {calculateDuration(execution.startTime, execution.endTime)}
                    </Descriptions.Item>
                    <Descriptions.Item label="Update Time">
                      {formatDate(execution.updateTime)}
                    </Descriptions.Item>
                    {execution.correlationId && (
                      <Descriptions.Item label="Correlation ID" span={2}>
                        {execution.correlationId}
                      </Descriptions.Item>
                    )}
                    {execution.parentWorkflowId && (
                      <Descriptions.Item label="Parent Workflow" span={2}>
                        <Button
                          type="link"
                          onClick={() =>
                            navigate(`/executions/${execution.parentWorkflowId}`)
                          }
                        >
                          {execution.parentWorkflowId}
                        </Button>
                      </Descriptions.Item>
                    )}
                  </Descriptions>
                </Card>
              ),
            },
            {
              key: "input",
              label: "Workflow Input/Output",
              children: (
                <Card>
                  <Tabs
                    items={[
                      {
                        key: "input",
                        label: "Input",
                        children: (
                          <pre
                            style={{
                              background: "#f5f5f5",
                              padding: 16,
                              borderRadius: 4,
                            }}
                          >
                            {JSON.stringify(execution.input || {}, null, 2)}
                          </pre>
                        ),
                      },
                      {
                        key: "output",
                        label: "Output",
                        children: (
                          <pre
                            style={{
                              background: "#f5f5f5",
                              padding: 16,
                              borderRadius: 4,
                            }}
                          >
                            {JSON.stringify(execution.output || {}, null, 2)}
                          </pre>
                        ),
                      },
                    ]}
                  />
                </Card>
              ),
            },
            {
              key: "json",
              label: "JSON",
              children: (
                <Card>
                  <pre
                    style={{
                      background: "#f5f5f5",
                      padding: 16,
                      borderRadius: 4,
                    }}
                  >
                    {JSON.stringify(execution, null, 2)}
                  </pre>
                </Card>
              ),
            },
          ]}
        />
      </div>

      <Drawer
        title={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
             <Title level={5} style={{ margin: 0 }}>
               Task: {selectedTask?.referenceTaskName}
             </Title>
             {selectedTask?.status && <StatusTag status={selectedTask.status} />}
          </div>
        }
        placement="right"
        onClose={() => setSelectedTask(null)}
        open={!!selectedTask}
        width={700}
        destroyOnClose
        footer={showActions ? (
          <Space style={{ float: 'right' }}>
             <Button 
               danger 
               icon={<CloseCircleOutlined />} 
               onClick={() => handleHumanAction("REJECTED")}
               loading={actionLoading}
             >
               Reject
             </Button>
             <Button 
               type="primary" 
               style={{ backgroundColor: '#52c41a', borderColor: '#52c41a' }}
               icon={<CheckCircleOutlined />} 
               onClick={() => handleHumanAction("APPROVED")}
               loading={actionLoading}
             >
               Approve
             </Button>
          </Space>
        ) : null}
      >
        {selectedTask && (
          <Tabs defaultActiveKey="summary">
            <Tabs.TabPane tab="Summary" key="summary">
              <Descriptions bordered column={1}>
                <Descriptions.Item label="Task ID">
                  {selectedTask.taskId}
                </Descriptions.Item>
                <Descriptions.Item label="Task Type">
                  {selectedTask.taskType}
                </Descriptions.Item>
                <Descriptions.Item label="Status">
                  <StatusTag status={selectedTask.status} />
                </Descriptions.Item>
                <Descriptions.Item label="Start Time">
                  {formatDate(selectedTask.startTime)}
                </Descriptions.Item>
                <Descriptions.Item label="End Time">
                  {formatDate(selectedTask.endTime)}
                </Descriptions.Item>
                {selectedTask.reasonForIncompletion && (
                  <Descriptions.Item label="Failure Reason">
                    <Text type="danger">
                      {selectedTask.reasonForIncompletion}
                    </Text>
                  </Descriptions.Item>
                )}
              </Descriptions>

              {showActions && (
                <Alert 
                  style={{ marginTop: 16 }}
                  message="Azione Richiesta"
                  description="Questo task richiede un intervento umano per procedere. Seleziona 'Approve' o 'Reject' per determinare il percorso del workflow."
                  type="info"
                  showIcon
                />
              )}
            </Tabs.TabPane>

            <Tabs.TabPane tab="Input" key="input">
              <pre
                style={{
                  background: "#f5f5f5",
                  padding: 16,
                  borderRadius: 4,
                  overflow: "auto",
                }}
              >
                {JSON.stringify(selectedTask.inputData || {}, null, 2)}
              </pre>
            </Tabs.TabPane>

            <Tabs.TabPane tab="Output" key="output">
              <pre
                style={{
                  background: "#f5f5f5",
                  padding: 16,
                  borderRadius: 4,
                  overflow: "auto",
                }}
              >
                {JSON.stringify(selectedTask.outputData || {}, null, 2)}
              </pre>
            </Tabs.TabPane>

            <Tabs.TabPane tab="JSON" key="json">
              <pre
                style={{
                  background: "#f5f5f5",
                  padding: 16,
                  borderRadius: 4,
                  overflow: "auto",
                }}
              >
                {JSON.stringify(selectedTask, null, 2)}
              </pre>
            </Tabs.TabPane>
          </Tabs>
        )}
      </Drawer>
    </>
  );
};

export default ExecutionDetailPage;