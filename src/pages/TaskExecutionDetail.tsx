import React, { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { Card, Descriptions, Typography, Spin, Collapse, message } from "antd";
import { api } from "../lib/api";
 // 👈 se hai axiosInstance altrove, correggi il percorso in base al tuo progetto

const { Title, Text } = Typography;
const { Panel } = Collapse;

const TaskExecutionDetail: React.FC = () => {
  const { taskId } = useParams<{ taskId: string }>();
  const [task, setTask] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchTask = async () => {
      try {
        const { data } = await api.get(`/tasks/${taskId}`); // ✅ endpoint corretto per i task
        setTask(data);
      } catch (err) {
        console.error(err);
        message.error("Impossibile recuperare i dettagli del task");
      } finally {
        setLoading(false);
      }
    };
    if (taskId) fetchTask();
  }, [taskId]);
  

  if (loading) return <Spin style={{ margin: 50 }} />;
  if (!task) return <Text>Nessun task trovato.</Text>;

  return (
    <div style={{ margin: 24 }}>
      <Title level={3}>Task Execution Detail</Title>

      <Card style={{ marginTop: 16 }}>
        <Descriptions bordered size="middle" column={1}>
          <Descriptions.Item label="Task ID">{task.taskId}</Descriptions.Item>
          <Descriptions.Item label="Task Type">{task.taskType}</Descriptions.Item>
          <Descriptions.Item label="Workflow ID">
            <Link to={`/executions/show/${task.workflowInstanceId}`}>
              {task.workflowInstanceId}
            </Link>
          </Descriptions.Item>
          <Descriptions.Item label="Status">{task.status}</Descriptions.Item>
          <Descriptions.Item label="Start Time">
            {task.startTime ? new Date(task.startTime).toLocaleString() : "-"}
          </Descriptions.Item>
          <Descriptions.Item label="End Time">
            {task.endTime ? new Date(task.endTime).toLocaleString() : "-"}
          </Descriptions.Item>
          <Descriptions.Item label="Duration">
            {task.startTime && task.endTime
              ? ((task.endTime - task.startTime) / 1000).toFixed(2) + "s"
              : "-"}
          </Descriptions.Item>
        </Descriptions>

        <Collapse style={{ marginTop: 24 }}>
          <Panel header="Input Data" key="input">
            <pre>{JSON.stringify(task.inputData, null, 2)}</pre>
          </Panel>
          <Panel header="Output Data" key="output">
            <pre>{JSON.stringify(task.outputData, null, 2)}</pre>
          </Panel>
          {task.logs?.length > 0 && (
            <Panel header="Logs" key="logs">
              <pre>{task.logs.join("\n")}</pre>
            </Panel>
          )}
        </Collapse>
      </Card>
    </div>
  );
};

export default TaskExecutionDetail;
