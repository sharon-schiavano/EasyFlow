// File: src/components/WorkflowExecutionDiagram.tsx
// ------------------------------------------------------------
// Visualizzazione grafica di un'esecuzione workflow Conductor
// tramite ReactFlow. Layout basato sulla DEFINIZIONE del workflow,
// con stato applicato dall'esecuzione.
// ------------------------------------------------------------

import React, { useEffect, useState } from "react";
import { Empty, Spin } from "antd";
import ReactFlow, {
  type Node,
  type Edge,
  Controls,
  Background,
  MiniMap,
  useNodesState,
  useEdgesState,
} from "reactflow";
import "reactflow/dist/style.css";
import axios from "axios";

import type { ExecutionStatus } from "../ConductorRefineModule";

export interface Task {
  taskId: string;
  taskType: string;
  status: string;
  startTime?: number;
  endTime?: number;
  executionTime?: number;
  referenceTaskName: string;
  seq?: number;
  reasonForIncompletion?: string;
  workflowTask?: any;
  outputData?: any;
  inputData?: any;
}

export interface WorkflowExecution {
  workflowId: string;
  workflowName: string;
  workflowType: string;
  version: number;
  status: ExecutionStatus;
  startTime: string | number;
  endTime?: string | number;
  updateTime?: string | number;
  parentWorkflowId?: string;
  correlationId?: string;
  reasonForIncompletion?: string;
  input?: Record<string, any>;
  output?: Record<string, any>;
  tasks?: Task[];
  ownerApp?: string;
  createTime?: string | number;
  variables?: Record<string, any>;
}

export interface WorkflowTask {
  name: string;
  taskReferenceName: string;
  type: string;
  optional?: boolean;
  forkTasks?: WorkflowTask[][];
  joinOn?: string[];
  decisionCases?: Record<string, WorkflowTask[]>;
  defaultCase?: WorkflowTask[];
  dynamicForkTasksParam?: string;
  dynamicForkTasksInputParamName?: string;
  [key: string]: any;
}

export interface WorkflowDefinition {
  name: string;
  description?: string;
  version: number;
  tasks: WorkflowTask[];
  inputParameters?: string[];
  outputParameters?: Record<string, any>;
  schemaVersion?: number;
  restartable?: boolean;
  ownerEmail?: string;
  timeoutPolicy?: string;
  timeoutSeconds?: number;
}

interface WorkflowExecutionDiagramProps {
  execution: WorkflowExecution;
  onNodeClick: (task: Task | null) => void;
  conductorApiUrl: string;
}

interface LayoutNode {
  id: string;
  label: string;
  type: string;
  x: number;
  y: number;
  status?: string;
}

const HORIZONTAL_SPACING = 250;
const VERTICAL_SPACING = 120;

const WorkflowExecutionDiagram: React.FC<WorkflowExecutionDiagramProps> = ({
  execution,
  onNodeClick,
  conductorApiUrl,
}) => {
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchDefinitionAndBuildDiagram = async () => {
      try {
        setLoading(true);
        setError(null);

        // 1. Carica la definizione del workflow usando axios
        const response = await axios.get<WorkflowDefinition>(
          `${conductorApiUrl}/metadata/workflow/${execution.workflowName}`,
          {
            params: { version: execution.version }
          }
        );

        const definition = response.data;

        // 2. Costruisci il layout dalla definizione
        const layoutNodes: LayoutNode[] = [];
        const layoutEdges: Array<{ source: string; target: string; animated?: boolean }> = [];

        let currentY = 0;
        const taskStatusMap = new Map<string, string>();

        // Mappa i task eseguiti per referenceTaskName
        if (execution.tasks) {
          execution.tasks.forEach((task) => {
            taskStatusMap.set(task.referenceTaskName, task.status);
          });
        }

        // Nodo START
        const startNode: LayoutNode = {
          id: "start",
          label: "Start",
          type: "input",
          x: 0,
          y: currentY,
        };
        layoutNodes.push(startNode);
        currentY += VERTICAL_SPACING;

        let previousNodeIds = ["start"];

        // 3. Processa i task dalla definizione
        const processTaskList = (
          tasks: WorkflowTask[],
          startX: number,
          startY: number,
          parentIds: string[]
        ): { endNodeIds: string[]; maxY: number } => {
          let currentX = startX;
          let currentY = startY;
          let lastNodeIds = parentIds;

          tasks.forEach((task) => {
            const nodeId = task.taskReferenceName;
            const status = taskStatusMap.get(nodeId);

            if (task.type === "FORK_JOIN" || task.type === "FORK_JOIN_DYNAMIC") {
              // Fork: crea branch paralleli
              const forkNodeId = `${nodeId}_fork`;
              layoutNodes.push({
                id: forkNodeId,
                label: `Fork: ${task.name}`,
                type: task.type,
                x: currentX,
                y: currentY,
                status,
              });

              // Collega i nodi precedenti al fork
              lastNodeIds.forEach((prevId) => {
                layoutEdges.push({
                  source: prevId,
                  target: forkNodeId,
                  animated: status === "IN_PROGRESS",
                });
              });

              currentY += VERTICAL_SPACING;
              const branchResults: string[][] = [];
              let maxBranchY = currentY;

              // Processa ogni branch
              if (task.forkTasks) {
                task.forkTasks.forEach((branch, branchIndex) => {
                  const branchX = currentX + branchIndex * HORIZONTAL_SPACING;
                  const result = processTaskList([...branch], branchX, currentY, [forkNodeId]);
                  branchResults.push(result.endNodeIds);
                  maxBranchY = Math.max(maxBranchY, result.maxY);
                });
              }

              currentY = maxBranchY + VERTICAL_SPACING;

              // Join node
              const joinNodeId = `${nodeId}_join`;
              layoutNodes.push({
                id: joinNodeId,
                label: `Join: ${task.name}`,
                type: "JOIN",
                x: currentX,
                y: currentY,
                status,
              });

              // Collega tutti i branch al join
              branchResults.flat().forEach((branchEndId) => {
                layoutEdges.push({
                  source: branchEndId,
                  target: joinNodeId,
                });
              });

              lastNodeIds = [joinNodeId];
              currentY += VERTICAL_SPACING;
            } else if (task.type === "DECISION" || task.type === "SWITCH") {
              // Decision: crea branch condizionali
              const decisionNodeId = nodeId;
              layoutNodes.push({
                id: decisionNodeId,
                label: `Decision: ${task.name}`,
                type: task.type,
                x: currentX,
                y: currentY,
                status,
              });

              lastNodeIds.forEach((prevId) => {
                layoutEdges.push({
                  source: prevId,
                  target: decisionNodeId,
                  animated: status === "IN_PROGRESS",
                });
              });

              currentY += VERTICAL_SPACING;
              const caseResults: string[][] = [];
              let maxCaseY = currentY;

              // Processa i case
              const cases = task.decisionCases || {};
              Object.entries(cases).forEach(([caseName, caseTasks], caseIndex) => {
                const caseX = currentX + caseIndex * HORIZONTAL_SPACING;
                const result = processTaskList(caseTasks, caseX, currentY, [decisionNodeId]);
                caseResults.push(result.endNodeIds);
                maxCaseY = Math.max(maxCaseY, result.maxY);
              });

              // Default case
              if (task.defaultCase && task.defaultCase.length > 0) {
                const defaultX = currentX + Object.keys(cases).length * HORIZONTAL_SPACING;
                const result = processTaskList(
                  task.defaultCase,
                  defaultX,
                  currentY,
                  [decisionNodeId]
                );
                caseResults.push(result.endNodeIds);
                maxCaseY = Math.max(maxCaseY, result.maxY);
              }

              lastNodeIds = caseResults.flat();
              currentY = maxCaseY + VERTICAL_SPACING;
            } else {
              // Task normale
              layoutNodes.push({
                id: nodeId,
                label: task.name,
                type: task.type,
                x: currentX,
                y: currentY,
                status,
              });

              lastNodeIds.forEach((prevId) => {
                layoutEdges.push({
                  source: prevId,
                  target: nodeId,
                  animated: status === "IN_PROGRESS",
                });
              });

              lastNodeIds = [nodeId];
              currentY += VERTICAL_SPACING;
            }
          });

          return { endNodeIds: lastNodeIds, maxY: currentY };
        };

        const result = processTaskList(definition.tasks, 0, currentY, previousNodeIds);
        currentY = result.maxY;
        previousNodeIds = result.endNodeIds;

        // Nodo END
        const endNode: LayoutNode = {
          id: "end",
          label: "End",
          type: "output",
          x: 0,
          y: currentY,
          status: execution.status,
        };
        layoutNodes.push(endNode);

        previousNodeIds.forEach((prevId) => {
          layoutEdges.push({
            source: prevId,
            target: "end",
          });
        });

        // 4. Converti in nodi ReactFlow
        const reactFlowNodes: Node[] = layoutNodes.map((node) => {
          const statusColor = getStatusColor(node.status);

          return {
            id: node.id,
            type: node.type === "input" ? "input" : node.type === "output" ? "output" : "default",
            data: {
              label: (
                <div style={{ textAlign: "center" }}>
                  <div style={{ fontWeight: "bold" }}>{node.label}</div>
                  {node.type !== "input" && node.type !== "output" && (
                    <div style={{ fontSize: "12px" }}>{node.type}</div>
                  )}
                  {node.status && (
                    <div style={{ fontSize: "11px", marginTop: "4px" }}>
                      {node.status}
                    </div>
                  )}
                </div>
              ),
            },
            position: { x: node.x, y: node.y },
            style: {
              background: statusColor,
              color: "white",
              border: "2px solid #555",
              borderRadius: "8px",
              padding: "10px",
              minWidth: "150px",
            },
          };
        });

        const reactFlowEdges: Edge[] = layoutEdges.map((edge, index) => ({
          id: `${edge.source}-${edge.target}-${index}`,
          source: edge.source,
          target: edge.target,
          animated: edge.animated,
        }));

        setNodes(reactFlowNodes);
        setEdges(reactFlowEdges);
      } catch (err) {
        console.error("Error building diagram:", err);
        setError(err instanceof Error ? err.message : "Unknown error");
      } finally {
        setLoading(false);
      }
    };

    fetchDefinitionAndBuildDiagram();
  }, [execution, conductorApiUrl, setNodes, setEdges]);

  const getStatusColor = (status?: string): string => {
    switch (status) {
      case "COMPLETED":
        return "#52c41a";
      case "FAILED":
        return "#ff4d4f";
      case "IN_PROGRESS":
      case "RUNNING":
        return "#1890ff";
      case "TIMED_OUT":
        return "#faad14";
      case "CANCELED":
      case "TERMINATED":
        return "#8c8c8c";
      default:
        return "#d9d9d9";
    }
  };

  const handleNodeClick = (_event: React.MouseEvent, node: Node) => {
    if (node.id === "start" || node.id === "end") {
      onNodeClick(null);
      return;
    }

    // Rimuovi suffissi _fork e _join per trovare il task
    const taskRefName = node.id.replace(/_fork$|_join$/, "");
    const task = execution.tasks?.find((t) => t.referenceTaskName === taskRefName);
    onNodeClick(task || null);
  };

  if (loading) {
    return (
      <div style={{ padding: "50px", textAlign: "center" }}>
        <Spin size="large" />
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ padding: "50px", textAlign: "center" }}>
        <Empty description={`Error: ${error}`} />
      </div>
    );
  }

  if (!execution.tasks || execution.tasks.length === 0) {
    return (
      <div style={{ padding: "50px", textAlign: "center" }}>
        <Empty description="No tasks to display" />
      </div>
    );
  }

  return (
    <div style={{ height: "600px", width: "100%" }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        fitView
        attributionPosition="bottom-left"
        onNodeClick={handleNodeClick}
      >
        <Background />
        <Controls />
        <MiniMap />
      </ReactFlow>
    </div>
  );
};

export default WorkflowExecutionDiagram;