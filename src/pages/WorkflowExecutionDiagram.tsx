// File: src/components/WorkflowExecutionDiagram.tsx
// ------------------------------------------------------------
// Visualizzazione grafica di un'esecuzione workflow Conductor
// tramite ReactFlow. Ogni task è un nodo, colorato in base allo stato.
// ------------------------------------------------------------

import React, { useEffect, useState, useMemo } from "react";
import ReactFlow, {
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
} from "reactflow";
import "reactflow/dist/style.css";
import { Card, Spin, Tag } from "antd";
import { api } from "../lib/api";

interface WorkflowExecutionDiagramProps {
  workflowId: string;
}

const colorByStatus = (status?: string) => {
  switch (status) {
    case "COMPLETED":
      return "#52c41a"; // verde
    case "FAILED":
    case "TERMINATED":
    case "TIMED_OUT":
      return "#f5222d"; // rosso
    case "RUNNING":
    case "IN_PROGRESS":
      return "#1890ff"; // blu
    case "SCHEDULED":
      return "#faad14"; // giallo
    default:
      return "#d9d9d9"; // grigio
  }
};

const WorkflowExecutionDiagram: React.FC<WorkflowExecutionDiagramProps> = ({ workflowId }) => {
  const [workflow, setWorkflow] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);

  // ------------------------------------------------------------
  // FETCH dati runtime del workflow (GET /workflow/:workflowId)
  // ------------------------------------------------------------
  const fetchWorkflow = async () => {
    setLoading(true);
    try {
      const { data } = await api.get(`/workflow/${workflowId}`);
      setWorkflow(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!workflowId) return;
  
    fetchWorkflow(); // prima fetch immediata
  
    const interval = setInterval(async () => {
      const { data } = await api.get(`/workflow/${workflowId}`);
      setWorkflow(data);
  
      if (data?.status === "COMPLETED" || data?.status === "FAILED") {
        clearInterval(interval);
      }
    }, 3000);
  
    return () => clearInterval(interval);
  }, [workflowId]);
  
  

  // ------------------------------------------------------------
  // Mapping dei task runtime → nodi ReactFlow
  // ------------------------------------------------------------
  useEffect(() => {
    if (!workflow || !Array.isArray(workflow.tasks)) return;

    const tasks = workflow.tasks;

    // posizionamento verticale progressivo
    const nodeList = tasks.map((t: any, i: number) => ({
      id: t.referenceTaskName || `task-${i}`,
      position: { x: 150, y: i * 120 },
      data: {
        label: `${t.taskType}\n(${t.status || "N/A"})`,
      },
      style: {
        border: `2px solid ${colorByStatus(t.status)}`,
        borderRadius: 8,
        padding: 8,
        background: "#fff",
        width: 180,
        textAlign: "center",
        whiteSpace: "pre-line",
      },
    }));

    const edgeList = tasks.slice(1).map((t: any, i: number) => ({
      id: `e${i}`,
      source: tasks[i].referenceTaskName || `task-${i}`,
      target: t.referenceTaskName || `task-${i + 1}`,
      animated: true,
      style: { stroke: "#999" },
    }));

    setNodes(nodeList);
    setEdges(edgeList);
  }, [workflow]);

  // ------------------------------------------------------------
  // Layout finale
  // ------------------------------------------------------------
  if (loading) {
    return (
      <Spin tip="Caricamento workflow...">
        <Card style={{ height: 500 }} />
      </Spin>
    );
  }

  if (!workflow) {
    return <Card>Nessun workflow trovato</Card>;
  }

  return (
    <Card
      title={`Diagramma esecuzione - ${workflow.workflowType || workflow.name}`}
      extra={<Tag color={colorByStatus(workflow.status)}>{workflow.status}</Tag>}
      style={{ height: 600 }}
    >
      <div style={{ width: "100%", height: "520px" }}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          fitView
        >
          <MiniMap nodeColor={(n) => colorByStatus(n?.data?.status)} />
          <Controls />
          <Background color="#f5f5f5" gap={12} />
        </ReactFlow>
      </div>
    </Card>
  );
};

export default WorkflowExecutionDiagram;
