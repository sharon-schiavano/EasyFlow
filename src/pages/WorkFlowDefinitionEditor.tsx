import React, { useEffect, useState } from "react";
import { Card, Row, Col, Input, Button, Space, message } from "antd";
import ReactFlow, {
    MiniMap,
    Controls,
    Background,
    useEdgesState,
    useNodesState,
    addEdge,
    MarkerType,
    type Edge,
    type OnConnect,
    type OnEdgeUpdateFunc,
    ConnectionMode,
} from "reactflow";

import "reactflow/dist/style.css";
import { api } from "../lib/api";
import { useNavigate, useParams } from "react-router-dom";
import { Handle, Position } from "reactflow";
import { } from "reactflow";


import {
    ApiOutlined,
    CodeOutlined,
    BranchesOutlined,
    SplitCellsOutlined,
    ClockCircleOutlined,
    CloudOutlined,
    ForkOutlined,
    InteractionOutlined,
} from "@ant-design/icons";


interface WorkflowTask {
    name: string;
    taskReferenceName?: string;
}

export const TASK_TYPES = [
    "SIMPLE",
    "HTTP",
    "FORK_JOIN",
    "DECISION",
    "EVENT",
    "WAIT",
    "LAMBDA",
    "SUB_WORKFLOW",
    "COMPENSATION",
] as const;

// ✅ Template JSON per ogni tipo di task compatibile con Conductor
const TASK_TEMPLATES: Record<TaskType, any> = {
    SIMPLE: {
        type: "SIMPLE",
        inputParameters: {},
        startDelay: 0,
        optional: false,
    },
    HTTP: {
        type: "HTTP",
        inputParameters: {
            http_request: {
                uri: "https://api.example.com",
                method: "GET",
            },
        },
    },
    EVENT: {
        type: "EVENT",
        inputParameters: {
            sink: "conductor",
        },
    },
    WAIT: {
        type: "WAIT",
        inputParameters: {
            duration: "1m",
        },
    },
    LAMBDA: {
        type: "LAMBDA",
        inputParameters: {
            scriptExpression: "return $.input * 2;",
        },
    },
    FORK_JOIN: {
        type: "FORK_JOIN",
        forkTasks: [
            [
                {
                    name: "branchA",
                    taskReferenceName: "branchA_ref",
                    type: "SIMPLE",
                    inputParameters: {},
                },
                {
                    name: "branchB",
                    taskReferenceName: "branchB_ref",
                    type: "SIMPLE",
                    inputParameters: {},
                },
            ],
        ],
    },
    DECISION: {
        type: "DECISION",
        caseValueParam: "status",
        decisionCases: {
            success: [
                {
                    name: "successTask",
                    taskReferenceName: "success_ref",
                    type: "SIMPLE",
                    inputParameters: {},
                },
            ],
            failure: [
                {
                    name: "failureTask",
                    taskReferenceName: "failure_ref",
                    type: "SIMPLE",
                    inputParameters: {},
                },
            ],
        },
    },
    COMPENSATION: {
        type: "COMPENSATION",
        compensationFor: "previous_task_ref",
    },
    SUB_WORKFLOW: {
        type: "SUB_WORKFLOW",
        subWorkflowParam: {
            name: "child_workflow",
            version: 1,
        },
    },
};


export type TaskType = typeof TASK_TYPES[number];


export default function WorkflowDefinitionEditor() {
    const navigate = useNavigate();
    const { name } = useParams();
    const isEdit = !!name;
    useEffect(() => {
        if (!name) return;
      
        const loadWorkflow = async () => {
          try {
            const { data } = await api.get(`/metadata/workflow/${encodeURIComponent(name)}`);
            setJsonText(JSON.stringify(data, null, 2));
            message.success("Workflow loaded");
          } catch (err: any) {
            message.error("Errore nel caricamento del workflow");
          }
        };
      
        loadWorkflow();
      }, [name]);
      

    const [nodes, setNodes, onNodesChange] = useNodesState([]);
    const [edges, setEdges, onEdgesChange] = useEdgesState([]);
    const [jsonText, setJsonText] = useState("{\n  \n}");
    const [editMode, setEditMode] = useState<"json" | "graph">("json");
    const styledEdges = edges.map((e) => ({
        ...e,
        style: {
            stroke: e.source.includes("compensation") ? "#722ed1" : "#1890ff",
            strokeWidth: 2,
            strokeDasharray: e.source.includes("compensation") ? "5,5" : "none",
        },
        animated: true,
        markerEnd: { type: MarkerType.ArrowClosed },
    }));

    const [isSyncing, setIsSyncing] = useState(false);

    useEffect(() => {
        if (nodes.length === 0) {
            setNodes([
                { id: "start", position: { x: 50, y: 0 }, data: { label: "Start" }, type: "input" },
                { id: "end", position: { x: 400, y: 600 }, data: { label: "End" }, type: "output" },
            ]);
        }
    }, []);

    const handleManualSync = () => {
        try {
          setIsSyncing(true);
      
          if (editMode === "json") {
            // 🔄 JSON → Graph
            const wf = JSON.parse(jsonText);
            if (!wf.tasks) {
              message.warning("Nessun task trovato nel JSON");
              return;
            }
      
            const wfNodes = wf.tasks.map((task: any, i: number) => ({
              id: task.taskReferenceName || `task-${i}`,
              position: { x: 200, y: i * 150 },
              data: {
                label: task.name,
                taskType: task.type || "SIMPLE",
              },
              type: "taskNode",
            }));
      
            const nodes = [
              { id: "start", position: { x: 50, y: 0 }, data: { label: "Start" }, type: "input" },
              ...wfNodes,
              {
                id: "end",
                position: { x: 400, y: wfNodes.length * 150 },
                data: { label: "End" },
                type: "output",
              },
            ];
      
            const edges = [
              { id: "e-start-0", source: "start", target: wfNodes[0]?.id || "end" },
              wfNodes.slice(0, -1).map((_: any, i: number) => ({
                id: `e${i}-${i + 1}`,
                source: wfNodes[i].id,
                target: wfNodes[i + 1].id,
              })),
              { id: "e-last-end", source: wfNodes.at(-1)?.id || "start", target: "end" },
            ];
      
            setNodes(nodes);
            setEdges(edges);
            message.success("✅ Grafo aggiornato dal JSON!");
          } else {
            // 🔄 Graph → JSON
            const tasks = nodes
              .filter((n) => n.id !== "start" && n.id !== "end")
              .map((n, i) => {
                const type = (n.data.taskType as TaskType) || "SIMPLE";
                const template = TASK_TEMPLATES[type] || TASK_TEMPLATES.SIMPLE;
                return {
                  name: `${type.toLowerCase()}_${i}`,
                  taskReferenceName: `${type.toLowerCase()}_${i}_ref`,
                  ...template,
                };
              });
      
            const wf = {
              name: name || "new_workflow",
              version: 1,
              tasks,
              schemaVersion: 2,
              restartable: true,
              ownerEmail: "example@lanificiodigitale.com",
            };
      
            setJsonText(JSON.stringify(wf, null, 2));
            message.success("✅ JSON aggiornato dal grafo!");
          }
        } catch (err) {
          message.error("Errore nella sincronizzazione");
        } finally {
          setIsSyncing(false);
        }
      };
      

    /*
    // Carica workflow se in modalità JSON (visualizzazione)
    useEffect(() => {
        // Evita di rigenerare nodi quando l’utente lavora in modalità grafica
        if (editMode !== "json" || isSyncing) return;

        try {
            const wf = JSON.parse(jsonText);
            if (!wf.tasks) return;

            // Genera i nodi dai task del JSON
            const wfNodes = wf.tasks.map((task: any, i: number) => ({
                id: task.taskReferenceName || `task-${i}`,
                position: { x: 200, y: i * 150 },
                data: {
                    label: task.name,
                    taskType: task.type || "SIMPLE", // così manteniamo il tipo anche nei nodi
                },
                type: "taskNode",
            }));

            // Aggiungi nodi fissi "Start" e "End"
            const nodes = [
                { id: "start", position: { x: 50, y: 0 }, data: { label: "Start" }, type: "input" },
                ...wfNodes,
                {
                    id: "end",
                    position: { x: 400, y: wfNodes.length * 150 },
                    data: { label: "End" },
                    type: "output",
                },
            ];

            // Crea edges sequenziali (semplici per ora)
            const edges = [
                { id: "e-start-0", source: "start", target: wfNodes[0]?.id || "end" },
                ...wfNodes.slice(0, -1).map((n: any, i: number) => ({
                    id: `e${i}-${i + 1}`,
                    source: wfNodes[i].id,
                    target: wfNodes[i + 1].id,
                })),
                { id: "e-last-end", source: wfNodes.at(-1)?.id || "start", target: "end" },
            ];

            setNodes(nodes);
            setEdges(edges);
        } catch (err) {
            console.warn("JSON non valido, impossibile generare nodi");
        }
    }, [jsonText, editMode]); // aggiungi anche editMode tra le dipendenze


    useEffect(() => {
        // Esegui solo quando siamo in modalità "graph" (editor visuale)
        if (editMode !== "graph") return;

        // Impedisce il loop con l'altro useEffect (JSON → grafo)
        setIsSyncing(true);

        // Costruisci l'array dei task in base ai nodi visivi
        const tasks = nodes
            .filter((n) => n.id !== "start" && n.id !== "end")
            .map((n, i) => {
                const type = (n.data.taskType as TaskType) || "SIMPLE";
                const template = TASK_TEMPLATES[type] || TASK_TEMPLATES.SIMPLE;

                return {
                    name: `${type.toLowerCase()}_${i}`,
                    taskReferenceName: `${type.toLowerCase()}_${i}_ref`,
                    ...template,
                };
            });

        // Costruisci l'oggetto workflow completo
        const wf = {
            name: name || "new_workflow",
            description: "Automatically generated workflow",
            version: 1,
            tasks,
            schemaVersion: 2,
            restartable: true,
            ownerEmail: "example@lanificiodigitale.com",
        };


        // Aggiorna il JSON in modo sicuro
        setJsonText(JSON.stringify(wf, null, 2));

        // Rilascia il flag dopo breve timeout per evitare rimbalzi con JSON→graph
        const timeout = setTimeout(() => setIsSyncing(false), 200);

        // Cleanup
        return () => clearTimeout(timeout);
    }, [nodes, edges, editMode]);
*/



    const onAddTask = (type: TaskType) => {
        const uniqueId = `${type.toLowerCase()}-${Date.now()}`;
        const yPos =
            100 + nodes.filter((n) => n.id !== "start" && n.id !== "end").length * 120;

        const newNode = {
            id: uniqueId,
            type: "taskNode",
            position: { x: 200, y: yPos },
            data: { label: type, taskType: type },
        };

        // Aggiungi il nuovo nodo
        setNodes((prevNodes) => {
            const updatedNodes = [...prevNodes, newNode];

            // 🔗 Collega automaticamente al nodo precedente (se esiste)
            const prev = prevNodes
                .filter((n) => n.id !== "start" && n.id !== "end")
                .at(-1);

            const newEdge = prev
                ? {
                    id: `e-${prev.id}-${uniqueId}`,
                    source: prev.id,
                    target: uniqueId,
                    type: "smoothstep",
                    animated: true,
                    markerEnd: { type: MarkerType.ArrowClosed },
                    updatable: true, // consente lo spostamento della freccia
                }
                : {
                    id: `e-start-${uniqueId}`,
                    source: "start",
                    target: uniqueId,
                    type: "smoothstep",
                    animated: true,
                    markerEnd: { type: MarkerType.ArrowClosed },
                    updatable: true, // anche qui
                };

            setEdges((eds) => [...eds, newEdge]);

            return updatedNodes;
        });
    };

    const onDeleteNode = (id: string) => {
        // Non permettere la rimozione di start/end
        if (id === "start" || id === "end") return;

        setNodes((nds) => nds.filter((n) => n.id !== id));
        setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
    };

    const onNodesChangeSafe = (changes: any) => {
        const filtered = changes.filter(
            (c: any) => !(c.type === "remove" && (c.id === "start" || c.id === "end"))
        );
        onNodesChange(filtered);
    };

    const TaskPalette: React.FC<{ onAdd: (type: TaskType) => void }> = ({ onAdd }) => (
        <Space wrap>
            {TASK_TYPES.map((t) => (
                <Button
                    key={t}
                    size="small"
                    onClick={() => onAdd(t)}
                    style={{ fontWeight: 500 }}
                >
                    {t}
                </Button>
            ))}
        </Space>
    );


    const onSave = async () => {
        try {
          const wf = JSON.parse(jsonText);
      
          // 🔹 Pulisci i campi non supportati dall’API standard
          const payload = {
            name: wf.name,
            version: wf.version,
            description: wf.description || "Generated from Workflow Editor",
            tasks: wf.tasks,
            schemaVersion: 2
          };
      
          if (isEdit) {
            await api.put(`/metadata/workflow/${encodeURIComponent(wf.name)}`, payload);
            message.success("Workflow updated successfully");
          } else {
            await api.post(`/metadata/workflow`, payload);
            message.success("Workflow created successfully");
          }
          navigate("/definitions");
        } catch (err: any) {
          console.error("Errore API:", err.response?.data || err.message);
          message.error(err.response?.data?.message || "Invalid JSON or API error");
        }
      };
      

    const nodeColor = (type?: TaskType) => {
        switch (type) {
            case "SIMPLE": return "rgba(145, 213, 255, 0.65)";
            case "HTTP": return "rgba(183, 235, 143, 0.65)";
            case "FORK_JOIN": return "rgba(255, 214, 102, 0.65)";
            case "DECISION": return "rgba(255, 163, 158, 0.65)";
            case "COMPENSATION": return "rgba(211, 173, 247, 0.65)";
            case "WAIT": return "rgba(240, 240, 240, 0.65)";
            case "EVENT": return "rgba(255, 173, 210, 0.65)";
            default: return "rgba(230, 247, 255, 0.65)";
        }
    };

    const typeIcons: Record<TaskType, React.ReactNode> = {
        SIMPLE: <CodeOutlined style={{ color: "#003a8c", fontSize: 20 }} />,
        HTTP: <ApiOutlined style={{ color: "#135200", fontSize: 20 }} />,
        FORK_JOIN: <ForkOutlined style={{ color: "#faad14" }} />,
        DECISION: <SplitCellsOutlined style={{ color: "#f5222d" }} />,
        EVENT: <InteractionOutlined style={{ color: "#eb2f96" }} />,
        WAIT: <ClockCircleOutlined style={{ color: "#595959" }} />,
        LAMBDA: <CloudOutlined style={{ color: "#13c2c2" }} />,
        SUB_WORKFLOW: <BranchesOutlined style={{ color: "#722ed1" }} />,
        COMPENSATION: <BranchesOutlined style={{ color: "#531dab" }} />,
    };

    const nodeTypes = {
        taskNode: ({ id, data }: any) => (
            <div
                style={{
                    paddingBlock: "16px",            // ↑↓ area cliccabile più ampia
                    paddingInline: "18px",           // ←→ area cliccabile più ampia
                    borderRadius: 10,
                    background: nodeColor(data.taskType),
                    border: "1.5px solid rgba(0,0,0,0.1)",
                    minWidth: 160,
                    boxShadow: "0 2px 5px rgba(0,0,0,0.15)",
                    fontFamily: "Inter, sans-serif",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    position: "relative",
                    cursor: "pointer",
                    transition: "none",
                    pointerEvents: "all",            // ✅ abilita click su tutto il nodo
                    outline: data.selected ? "2px solid #1890ff" : "none",  // ✅ evidenzia se selezionato
                }}

            >
                <Handle type="target" position={Position.Left} />

                {/* ✅ Icona + label inline */}
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <div style={{ fontSize: 18 }}>
                        {typeIcons[data.taskType as TaskType] || <CodeOutlined />}
                    </div>
                    <span style={{ fontWeight: 600, fontSize: 13 }}>
                        {data.label}
                    </span>
                </div>

                {/* ❌ X per eliminare il nodo */}
                <div
                    onPointerDown={(e) => e.stopPropagation()} // 👈 blocca drag/select
                    onClick={(e) => {
                        e.stopPropagation();
                        onDeleteNode(id);
                    }}
                    style={{
                        position: "absolute",
                        top: 4,
                        right: 4,
                        width: 18,
                        height: 18,
                        borderRadius: "50%",
                        background: "rgba(255, 77, 79, 0.1)",
                        color: "#ff4d4f",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontWeight: 600,
                        fontSize: 12,
                        lineHeight: 1,
                        cursor: "pointer",
                        transition: "background 0.2s",
                    }}
                >
                    ✕
                </div>

                <Handle type="source" position={Position.Right} />
            </div>
        ),
    };



    return (
        <Card
            title={isEdit ? `Edit Workflow: ${name}` : "New Workflow Definition"}
            extra={
                <Space>
                    <Button
                        icon={<CodeOutlined />}
                        type={editMode === "json" ? "primary" : "default"}
                        onClick={() => setEditMode("json")}
                    >
                        JSON Mode
                    </Button>
                    <Button
                        icon={<BranchesOutlined />}
                        type={editMode === "graph" ? "primary" : "default"}
                        onClick={() => setEditMode("graph")}
                    >
                        Editor Mode
                    </Button>
                    <Button
                        loading={isSyncing}
                        onClick={handleManualSync}
                        type="dashed"
                        icon={<InteractionOutlined />}
                    >
                        Sync JSON ↔ Graph
                    </Button>
                    
                </Space>
            }
        >
            <Row gutter={16}>
                {/* --- COL SINISTRA: Editor Grafico --- */}
                <Col span={14}>
                    <div
                        style={{
                            height: 600,
                            border: "1px solid #eee",
                            borderRadius: 8,
                            position: "relative",
                            overflow: "hidden",
                            backgroundClip: "padding-box",
                        }}
                    >
                        {/* Canvas ReactFlow */}
                        <div
                            style={{
                                height: "100%",
                                width: "100%",
                                position: "relative",
                                zIndex: 1,
                                pointerEvents: editMode === "graph" ? "auto" : "none", // attivo solo in Editor Mode
                            }}
                        >
                            <ReactFlow
                                nodes={nodes}
                                edges={styledEdges}
                                onNodesChange={onNodesChangeSafe}
                                onEdgesChange={onEdgesChange}
                                onConnect={(params) =>
                                    setEdges((eds) =>
                                        addEdge(
                                            {
                                                ...params,
                                                type: "smoothstep",
                                                animated: true,
                                                markerEnd: { type: MarkerType.ArrowClosed },
                                                updatable: true,
                                            },
                                            eds
                                        )
                                    )
                                }
                                onEdgeUpdate={((oldEdge, newConnection) => {
                                    setEdges((eds: Edge[]) =>
                                        eds.map((e) =>
                                            e.id === oldEdge.id
                                                ? ({
                                                    ...e,
                                                    source: newConnection.source,
                                                    target: newConnection.target,
                                                } as Edge)
                                                : e
                                        )
                                    );
                                }) as OnEdgeUpdateFunc}
                                fitView
                                connectionMode={ConnectionMode.Loose}
                                nodeTypes={nodeTypes}
                                proOptions={{ hideAttribution: true }}
                            >
                                <MiniMap />
                                <Controls />
                                <Background gap={16} />
                            </ReactFlow>
                        </div>

                        {/* Palette di task */}
                        {editMode === "graph" && (
                            <div
                                style={{
                                    position: "absolute",
                                    bottom: 12,
                                    left: 12,
                                    background: "rgba(255,255,255,0.97)",
                                    padding: "8px 12px",
                                    borderRadius: 8,
                                    boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
                                    zIndex: 9999,
                                    display: "flex",
                                    flexWrap: "wrap",
                                    gap: 6,
                                }}
                            >
                                {TASK_TYPES.map((t) => (
                                    <Button
                                        key={t}
                                        size="small"
                                        style={{ fontWeight: 500, cursor: "pointer" }}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onAddTask(t);
                                        }}
                                    >
                                        {t}
                                    </Button>
                                ))}
                            </div>
                        )}
                    </div>
                </Col>

                {/* --- COL DESTRA: JSON --- */}
                <Col
                    span={10}
                    style={{
                        maxHeight: 600,
                        overflowY: "auto",
                        paddingRight: 8,
                    }}
                >
                    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
                        <Input.TextArea
                            value={jsonText}
                            readOnly={editMode === "graph"} // ✅ ora è solo lettura ma scrollabile
                            onChange={(e) => editMode === "json" && setJsonText(e.target.value)}
                            style={{
                                flex: 1,
                                minHeight: 550,
                                overflowY: "auto",
                                resize: "none",
                                padding: "10px 12px",
                                borderRadius: 8,
                                border: "1px solid #d9d9d9",
                                fontSize: 13,
                                lineHeight: 1.5,
                                fontFamily: "Consolas, monospace",
                                backgroundColor: editMode === "graph" ? "#fafafa" : "white",
                                cursor: editMode === "graph" ? "not-allowed" : "text",
                            }}
                        />

                        <div style={{ marginTop: 10, textAlign: "right" }}>
                            <Button type="primary" onClick={onSave} style={{ marginRight: 8 }}>
                                Save
                            </Button>
                            <Button onClick={() => navigate("/definitions")}>Cancel</Button>
                        </div>
                    </div>
                </Col>
            </Row>
        </Card>

    );
}
