import React, { useEffect, useState } from "react";
import { Card, Row, Col, Input, Button, Space, message } from "antd";
import ReactFlow, {
    MiniMap,
    Controls,
    Background,
    useEdgesState,
    useNodesState,
    MarkerType,
    type Edge,
    type OnEdgeUpdateFunc,
    ConnectionMode,
    applyEdgeChanges,
    type EdgeChange,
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
    NodeIndexOutlined,
    PoweroffOutlined,
    PlayCircleOutlined,
    StopOutlined,
} from "@ant-design/icons";
import { useRef } from "react";


interface WorkflowTask {
    name: string;
    taskReferenceName?: string;
}

import { flushSync } from "react-dom";
import { Drawer } from "antd";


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

// Aggiungiamo anche i system task e quelli speciali (START/END)
export type TaskType =
    | typeof TASK_TYPES[number]
    | "JOIN"
    | "TERMINATE"
    | "START"
    | "END";


// Template JSON per ogni tipo di task compatibile con Conductor
const TASK_TEMPLATES: Record<TaskType, any> = {
    // Task base
    SIMPLE: {
        type: "SIMPLE",
        inputParameters: {},
        startDelay: 0,
        optional: false,
    },

    // 🌐 HTTP request
    HTTP: {
        type: "HTTP",
        inputParameters: {
            http_request: {
                uri: "https://api.example.com",
                method: "GET",
                headers: {},
                body: {},
            },
        },
        startDelay: 0,
        optional: false,
    },

    // 🧩 Attesa
    WAIT: {
        type: "WAIT",
        inputParameters: {
            duration: "1m", // supporta anche 60s o espressioni
        },
    },

    // ⚡ Esecuzione script inline
    LAMBDA: {
        type: "LAMBDA",
        inputParameters: {
            scriptExpression: "return $.input * 2;",
        },
    },

    // 🔔 Evento
    EVENT: {
        type: "EVENT",
        sink: "conductor",
        inputParameters: {},
    },

    // 🔄 Sub-workflow
    SUB_WORKFLOW: {
        type: "SUB_WORKFLOW",
        subWorkflowParam: {
            name: "child_workflow",
            version: 1,
        },
    },

    // 🧵 Fork parallelo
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
            ],
            [
                {
                    name: "branchB",
                    taskReferenceName: "branchB_ref",
                    type: "SIMPLE",
                    inputParameters: {},
                },
            ],
        ],
        joinOn: ["branchA_ref", "branchB_ref"], // collegamento logico al join
    },

    // ⚖️ Decision logic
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
        defaultCase: [
            {
                name: "defaultTask",
                taskReferenceName: "default_ref",
                type: "SIMPLE",
                inputParameters: {},
            },
        ],
    },

    // 🩹 Compensation (rollback logic)
    COMPENSATION: {
        type: "COMPENSATION",
        compensationFor: "previous_task_ref",
    },

    JOIN: { type: "JOIN", joinOn: [] },
    TERMINATE: { type: "TERMINATE", inputParameters: {} },
    START: { type: "START" },
    END: { type: "END" },
};

export const SYSTEM_TASK_TEMPLATES = {
    JOIN: {
        type: "JOIN",
        joinOn: ["branchA_ref", "branchB_ref"],
        meta: {
            multipleInputs: true,
            multipleOutputs: false,
            color: "gold",
        },
    },
    TERMINATE: {
        type: "TERMINATE",
        inputParameters: {
            terminationStatus: "FAILED",
            workflowOutput: {
                reason: "Workflow terminated manually",
            },
        },
        meta: {
            isTerminal: true,
            color: "red",
        },
    },
};

export const ALL_TASK_TEMPLATES = {
    ...TASK_TEMPLATES, // la tua mappa principale
    ...SYSTEM_TASK_TEMPLATES,
};

// Edge helpers: stile e utilità comuni (dedupe, sanitize, id deterministico)
const EDGE_STYLE = {
    type: "smoothstep" as const,
    animated: true,
    markerEnd: { type: MarkerType.ArrowClosed },
    updatable: true,
};


// crea un id di edge deterministico e applica stile/marker comuni
const makeEdge = (source: string, target: string, extra: any = {}) => ({
    id: `e-${source}->${target}`,
    source,
    target,
    ...EDGE_STYLE,
    ...extra,
});

// Rimuove duplicati (stessa coppia source→target)
const dedupeEdges = (list: any[]) => {
    const seen = new Set<string>();
    return list.filter((e) => {
        const k = `${e.source}->${e.target}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
    });
};

//Scarta archi che puntano a nodi inesistenti
const sanitizeEdges = (nodesArr: any[], edgesArr: any[]) => {
    const ids = new Set(nodesArr.map((n: any) => n.id));
    return edgesArr.filter((e: any) => ids.has(e.source) && ids.has(e.target));
};

//Default del workflow (metadati minimi compatibili Conductor)
const WF_DEFAULT = {
    name: "",
    description: "",
    version: 1,
    tasks: [],
    inputParameters: [],
    outputParameters: {},
    schemaVersion: 2,
    restartable: true,
    workflowStatusListenerEnabled: false,
    ownerEmail: "example@lanificiodigitale.com",
    timeoutPolicy: "ALERT_ONLY",
    timeoutSeconds: 0,
};



export default function WorkflowDefinitionEditor() {
    const navigate = useNavigate();
    const { name } = useParams();
    const isEdit = !!name;

    const loadedRef = useRef(false);

    useEffect(() => {
        if (!name || loadedRef.current) return;
        loadedRef.current = true;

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
    const [jsonErr, setJsonErr] = useState<{ msg: string; line: number; col: number } | null>(null); //// errore JSON (per bordo rosso + toast con riga/colonna)
    const [lastSyncedJson, setLastSyncedJson] = useState<string>(""); //// ultimo JSON con cui abbiamo fatto json->graph (serve per non ricostruire inutilmente)
    const [isDrawerOpen, setDrawerOpen] = useState(false);


    const firstModeChangeRef = useRef(true);
    const prevModeRef = useRef<"json" | "graph">(editMode);
    type SyncDirection = "json->graph" | "graph->json";


    useEffect(() => {
        if (isSyncing) return;

        if (editMode === "graph") {
            if (!jsonErr && jsonText !== lastSyncedJson) {
                handleManualSync({ silent: true, direction: "json->graph" });
            }
            return;
        }

        if (editMode === "json") {
            handleManualSync({ silent: true, direction: "graph->json" });
        }

    }, [editMode]);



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
        if (nodes.length > 0 && jsonText.trim() === "{\n  \n}") {
            setJsonText(JSON.stringify(WF_DEFAULT, null, 2));
        }
    }, [nodes]);


    useEffect(() => {
        if (nodes.length === 0) {
            flushSync(() => {
                setNodes([
                    { id: "start", position: { x: 50, y: 0 }, data: { label: "Start", taskType: "START" }, type: "input" },
                    { id: "end", position: { x: 400, y: 600 }, data: { label: "End", taskType: "END" }, type: "output" },
                ]);
            });
        }
    }, []);

    //Ordina i nodi per esportazione in JSON (catena principale + rami residui)
    function orderTasksFromGraph(
        nodes: any[],
        edges: { source: string; target: string }[]
    ) {
        const tasks = nodes.filter(n => n.id !== "start" && n.id !== "end");
        const idSet = new Set(tasks.map(t => t.id));
        const incoming = new Map<string, number>();
        const nexts = new Map<string, string[]>();

        tasks.forEach(n => { incoming.set(n.id, 0); nexts.set(n.id, []); });

        edges.forEach(e => {
            if (idSet.has(e.source) && idSet.has(e.target)) {
                incoming.set(e.target, (incoming.get(e.target) || 0) + 1);
                nexts.get(e.source)!.push(e.target);
            }
        });

        // primo nodo
        const first =
            edges.find(e => e.source === "start" && idSet.has(e.target))?.target ||
            tasks.find(n => (incoming.get(n.id) || 0) === 0)?.id;

        const ordered: any[] = [];
        const visited = new Set<string>();

        let cur = first;
        while (cur && !visited.has(cur)) {
            const node = tasks.find(n => n.id === cur);
            if (!node) break;
            ordered.push(node);
            visited.add(cur);
            cur = (nexts.get(cur) || [])[0];  // catena principale
        }

        // eventuali rami non visitati (join/fork): append in coda
        tasks.forEach(n => { if (!visited.has(n.id)) ordered.push(n); });

        // fallback: se non abbiamo trovato niente, usa ordinamento per Y
        if (!ordered.length) {
            return tasks.slice().sort((a, b) => a.position?.y - b.position?.y);
        }
        return ordered;
    }

    //Parse JSON con reporting (line, col); rilancia l’errore per la UI
    const safeParseJson = (text: string) => {
        try {
            const obj = JSON.parse(text);
            setJsonErr(null);
            return obj;
        } catch (e: any) {
            // prova a estrarre la "position N" dall'errore standard del V8
            const m = /position (\d+)/.exec(e.message);
            if (m) {
                const pos = Number(m[1]);
                const upto = text.slice(0, pos);
                const line = upto.split("\n").length;
                const col = pos - (upto.lastIndexOf("\n") + 1);
                setJsonErr({ msg: e.message, line, col });
                message.error(`JSON non valido (riga ${line}, col ${col})`);
            } else {
                setJsonErr({ msg: e.message, line: -1, col: -1 });
                message.error("JSON non valido");
            }
            throw e;
        }
    };

    // Sincronizzazione bidirezionale JSON↔Graph; “json->graph” costruisce nodi/archi, “graph->json” esporta tasks ordinati.
    const handleManualSync = (
        { silent = false, direction }: { silent?: boolean; direction?: SyncDirection } = {}
    ) => {
        try {
            setIsSyncing(true);

            const dir: SyncDirection =
                direction ?? (editMode === "json" ? "json->graph" : "graph->json");

            if (dir === "json->graph") {
                if (jsonText === lastSyncedJson) {
                    // se farai autosync, lascia silenzioso; niente toast qui
                    return;
                }

                // 1) parse sicuro
                const wf = safeParseJson(jsonText);

                // 2) costruisci grafo dal JSON
                const { nodes: gNodes, edges: gEdges } = parseWorkflowJson(wf, { silent });

                // 3) preserva posizioni di start/end se già presenti
                const startPos = nodes.find(n => n.id === "start")?.position || { x: 50, y: 0 };
                const endPos = nodes.find(n => n.id === "end")?.position
                    || { x: 400, y: Math.max(150, gNodes.length * 150) };

                const baseNodes = [
                    { id: "start", position: startPos, data: { label: "Start", taskType: "START" }, type: "input" },
                    ...gNodes,
                    { id: "end", position: endPos, data: { label: "End", taskType: "END" }, type: "output" },
                ];

                // 4) bordi impliciti start primo e ultimo end
                const withBounds = [
                    ...(gNodes.length ? [makeEdge("start", gNodes[0].id)] : []),
                    ...gEdges,
                    ...(gNodes.length ? [makeEdge(gNodes[gNodes.length - 1].id, "end")] : []),
                ];

                // 5) pulizia + dedupe una sola volta
                const cleaned = dedupeEdges(sanitizeEdges(baseNodes, withBounds));

                flushSync(() => {
                    setNodes(baseNodes);
                    setEdges(cleaned);
                });

                setLastSyncedJson(jsonText);
                if (!silent) message.success("✅ Grafo aggiornato dal JSON!");
            } else {
                // EXPORT: Graph JSON
                const ordered = orderTasksFromGraph(nodes, edges);

                const tasks = ordered.map((n, i) => {
                    const type = (n.data?.taskType as TaskType) || "SIMPLE";
                    const template = ALL_TASK_TEMPLATES[type] || ALL_TASK_TEMPLATES.SIMPLE;
                    return {
                        name: `${type.toLowerCase()}_${i}`,
                        taskReferenceName: `${type.toLowerCase()}_${i}_ref`,
                        ...template,
                    };
                });

                const wf = { ...WF_DEFAULT, name: name || WF_DEFAULT.name, tasks };
                const text = JSON.stringify(wf, null, 2);
                setJsonText(text);
                setLastSyncedJson(text);

                if (!silent) message.success("✅ JSON aggiornato dal grafo!");
            }
        } catch (err) {
            console.error("Errore sincronizzazione JSON↔Graph:", err);
            if (!silent && !jsonErr) message.error("Errore nella sincronizzazione");
        } finally {
            setIsSyncing(false);
        }
    };

    useEffect(() => {
        if (editMode !== "graph" || isSyncing) return;
        handleManualSync({ silent: true, direction: "graph->json" });

    }, [nodes, edges]);

    useEffect(() => {
        // se qualche edge puntasse a nodi non più presenti, sparisce qui
        setEdges((eds) => sanitizeEdges(nodes, eds));
    }, [nodes]);

    // Crea un nodo con id univoco, posizione verticale incrementale e lo collega all’ultimo nodo (o a start)
    const onAddTask = (type: TaskType) => {
        if (type === "START" || type === "END") {
            message.info("Start/End sono elementi decorativi e non si aggiungono come task.");
            return;
        }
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

            // Collega automaticamente al nodo precedente (se esiste)
            const prev = prevNodes
                .filter((n) => n.id !== "start" && n.id !== "end")
                .at(-1);

            const newEdge = prev
                ? makeEdge(prev.id, uniqueId)
                : makeEdge("start", uniqueId);

            setEdges((eds) => dedupeEdges([...eds, newEdge]));

            return updatedNodes;
        });
    };

    // Evita la rimozione di start/end; pulizia archi collegati.
    const onDeleteNode = (id: string) => {
        if (id === "start" || id === "end") return;

        setNodes((nds) => nds.filter((n) => n.id !== id));
        setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
    };

    //Alla rimozione di un nodo: rimuove gli archi incidenti e collega ogni predecessore a ogni successore (ponteggio) + dedupe/sanitize.
    const onNodesChangeSafe = (changes: any) => {
        const filtered = changes.filter(
            (c: any) => !(c.type === "remove" && (c.id === "start" || c.id === "end"))
        );

        const removedIds: string[] = changes
            .filter((c: any) => c.type === "remove")
            .map((c: any) => c.id);

        if (removedIds.length) {
            setEdges((eds) => {
                let next = eds;

                for (const rid of removedIds) {
                    // predecessori (rid) e successori (rid)
                    const preds = next.filter(e => e.target === rid).map(e => e.source);
                    const succs = next.filter(e => e.source === rid).map(e => e.target);

                    // rimuovi archi che toccano il nodo
                    next = next.filter(e => e.source !== rid && e.target !== rid);

                    // ponteggia: predecessori -> successori
                    preds.forEach(p => {
                        succs.forEach(s => {
                            if (p !== s) next.push(makeEdge(p, s));
                        });
                    });
                }

                // pulizia finale
                const remainingNodes = nodes.filter(n => !removedIds.includes(n.id));
                return dedupeEdges(sanitizeEdges(remainingNodes, next));
            });
        }

        onNodesChange(filtered);
    };

    //Applica le modifiche agli archi e rimuove quelli verso nodi non più presenti
    const onEdgesChangeSafe = (changes: EdgeChange[]) => {
        setEdges((eds) => sanitizeEdges(nodes, applyEdgeChanges(changes, eds)));
    };



    const TaskPalette: React.FC<{ onAdd: (type: TaskType) => void }> = ({ onAdd }) => (
        <Space wrap>
            {editMode === "graph" && (
                <div style={{ position: "absolute", bottom: 12, left: 12, background: "rgba(255,255,255,0.97)", padding: "8px 12px", borderRadius: 8, boxShadow: "0 2px 8px rgba(0,0,0,0.15)", zIndex: 9999, display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {([...TASK_TYPES, "JOIN", "TERMINATE"] as TaskType[]).map((t) => (
                        <Button
                            key={t}
                            size="small"
                            style={{ fontWeight: 500, cursor: "pointer" }}
                            onClick={(e) => { e.stopPropagation(); onAddTask(t); }}
                        >
                            {t}
                        </Button>
                    ))}
                </div>
            )}

        </Space>
    );


    const onSave = async () => {
        try {
            const wf = JSON.parse(jsonText);

            // Normalizza il payload per Conductor
            const payload = {
                name: wf.name || "new_workflow",
                description: wf.description || "Generated from Workflow Editor",
                version: wf.version || 1,
                tasks: (wf.tasks || []).map((t: any) => ({
                    name: t.name,
                    taskReferenceName: t.taskReferenceName,
                    type: t.type,
                    inputParameters: t.inputParameters || {},
                    startDelay: t.startDelay || 0,
                    optional: t.optional ?? false,
                    decisionCases: t.decisionCases || {},
                    defaultCase: t.defaultCase || [],
                    forkTasks: t.forkTasks || [],
                    joinOn: t.joinOn || [],
                    asyncComplete: t.asyncComplete ?? false
                })),
                inputParameters: wf.inputParameters || [],
                outputParameters: wf.outputParameters || {},
                failureWorkflow: wf.failureWorkflow || "",
                schemaVersion: wf.schemaVersion || 2,
                restartable: wf.restartable ?? true,
                workflowStatusListenerEnabled: wf.workflowStatusListenerEnabled ?? false,
                ownerEmail: wf.ownerEmail || "example@lanificiodigitale.com",
                timeoutPolicy: wf.timeoutPolicy || "ALERT_ONLY",
                timeoutSeconds: wf.timeoutSeconds || 0,
                variables: wf.variables || {},
                inputTemplate: wf.inputTemplate || {},
                metadata: wf.metadata || {},
                maskedFields: wf.maskedFields || [],
            };

            // Validazione base prima del submit
            if (!payload.tasks.length) {
                message.warning("⚠️ Nessun task nel workflow");
                return;
            }
            if (!payload.name.trim()) {
                message.warning("⚠️ Nome workflow mancante");
                return;
            }

            // Chiamata API
            if (isEdit) {
                await api.put(`/metadata/workflow`, payload);
                message.success("Workflow aggiornato con successo");
            } else {
                console.log("Payload inviato a Conductor:", payload);
                await api.post(`/metadata/workflow`, payload);
                message.success("Workflow creato con successo");
            }

            navigate("/definitions");
        } catch (err: any) {
            console.error("Conductor error detail:", err.response?.data);
            console.error("Errore API:", err.response?.data || err.message);
            message.error(err.response?.data?.message || "Errore nel salvataggio del workflow");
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
            case "JOIN": return "rgba(250, 173, 20, 0.65)"; // giallo dorato
            case "TERMINATE": return "rgba(255, 77, 79, 0.65)"; // rosso acceso
            case "START": return "rgba(82, 196, 26, 0.65)"; // verde
            case "END": return "rgba(24, 144, 255, 0.65)"; // blu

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
        JOIN: <NodeIndexOutlined style={{ color: "#faad14", fontSize: 20 }} />,
        TERMINATE: <PoweroffOutlined style={{ color: "#ff4d4f", fontSize: 20 }} />,
        START: <PlayCircleOutlined style={{ color: "#52c41a", fontSize: 20 }} />,
        END: <StopOutlined style={{ color: "#1890ff", fontSize: 20 }} />,
    };

    const nodeTypes = {
        taskNode: ({ id, data }: any) => (
            <div
                style={{
                    paddingBlock: "16px",
                    paddingInline: "18px",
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
                    pointerEvents: "all",
                    outline: data.selected ? "2px solid #1890ff" : "none",
                }}

            >
                <Handle type="target" position={Position.Left} />

                {/* Icona + label inline */}
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <div style={{ fontSize: 18 }}>
                        {typeIcons[data.taskType as TaskType] || <CodeOutlined />}
                    </div>
                    <span style={{ fontWeight: 600, fontSize: 13 }}>
                        {data.label}
                    </span>
                </div>

                {/* X per eliminare il nodo */}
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

    // Traduzione JSON Grafo
    //costruzione del grafo a partire dal workflow JSON (backbone + decision/fork)
    const parseWorkflowJson = (workflowJson: any, opts?: { silent?: boolean }) => {
        if (!workflowJson || !Array.isArray(workflowJson.tasks)) {
            if (!opts?.silent) message.warning("Il JSON del workflow non contiene task validi");
            return { nodes: [], edges: [] };
        }

        const tasks = workflowJson.tasks as any[];

        const nodes = tasks.map((task, idx) => ({
            id: task.taskReferenceName || `task_${idx}`,
            type: "taskNode",
            position: { x: 220, y: 120 + idx * 140 },
            data: {
                label: `${task.name || "Task"} (${task.type || "UNKNOWN"})`,
                taskType: task.type,
                referenceName: task.taskReferenceName,
            },
        }));

        const edges: any[] = [];

        // 1) backbone sequenziale sempre presente
        for (let i = 0; i < nodes.length - 1; i++) {
            edges.push(makeEdge(nodes[i].id, nodes[i + 1].id));
        }

        // 2) edge espliciti (next/decision/fork)
        tasks.forEach((t) => {
            const src = t.taskReferenceName;

            if (Array.isArray(t.next) && t.next.length) {
                t.next.forEach((n: string) => edges.push(makeEdge(src, n)));
            }

            if (t.type === "DECISION" && t.decisionCases) {
                Object.values(t.decisionCases).forEach((arr: any) => {
                    (arr as any[]).forEach((st: any) =>
                        edges.push(makeEdge(src, st.taskReferenceName))
                    );
                });
            }

            if (t.type === "FORK_JOIN" && Array.isArray(t.forkTasks)) {
                t.forkTasks.flat().forEach((st: any) =>
                    edges.push(makeEdge(src, st.taskReferenceName, { label: "fork" }))
                );
            }
        });

        return { nodes, edges: dedupeEdges(edges) };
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
                        disabled={!!jsonErr && editMode === "json"}
                        onClick={() => handleManualSync({
                            direction: editMode === "json" ? "json->graph" : "graph->json",
                        })}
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
                            overflow: "visible",
                            backgroundClip: "padding-box",
                            background: "#fff",
                        }}
                    >
                        {/* Bottone Palette dentro il contenitore */}
                        <Button
                            type="default"
                            size="small"
                            onClick={() => setDrawerOpen(true)}
                            icon={<BranchesOutlined />}
                            style={{ position: "absolute", top: 12, left: 12, zIndex: 10 }}
                        >
                            Palette Task
                        </Button>

                        {/* Canvas ReactFlow */}
                        <div
                            style={{
                                height: "100%",
                                width: "100%",
                                position: "relative",
                                zIndex: 1,
                                pointerEvents: editMode === "graph" ? "auto" : "none",
                            }}
                        >
                            <ReactFlow
                                nodes={nodes}
                                edges={styledEdges}
                                onNodesChange={onNodesChangeSafe}
                                onEdgesChange={onEdgesChangeSafe}
                                onConnect={(params) =>
                                    setEdges((eds) =>
                                        dedupeEdges([
                                            ...eds,
                                            makeEdge(params.source as string, params.target as string),
                                        ])
                                    )
                                }
                                onEdgeUpdate={((oldEdge, newConn) => {
                                    setEdges((eds: Edge[]) =>
                                        dedupeEdges(
                                            eds.map((e) =>
                                                e.id === oldEdge.id
                                                    ? { ...e, source: newConn.source as string, target: newConn.target as string }
                                                    : e
                                            )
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

                        {/* Drawer dockato a SINISTRA, locale al contenitore, DA SPOSTARE */}
                        <Drawer
                            title="Task disponibili"
                            placement="left"
                            open={isDrawerOpen}
                            onClose={() => setDrawerOpen(false)}
                            width={280}
                            mask={false}
                            getContainer={false}
                            styles={{ body: { padding: 8 } }}
                        >
                            <Space direction="vertical" style={{ width: "100%" }}>
                                {([...TASK_TYPES, "JOIN", "TERMINATE"] as TaskType[]).map((t) => (
                                    <Button
                                        key={t}
                                        block
                                        style={{ textAlign: "left", fontWeight: 500 }}
                                        onClick={() => {
                                            setDrawerOpen(false);
                                            onAddTask(t);
                                        }}
                                    >
                                        {t}
                                    </Button>
                                ))}
                            </Space>
                        </Drawer>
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
                            readOnly={editMode === "graph"}
                            onChange={(e) => {
                                if (editMode === "json") {
                                    const v = e.target.value;
                                    setJsonText(v);
                                    // validazione live solo per bordo rosso
                                    try { JSON.parse(v); setJsonErr(null); } catch (_) { }
                                }
                            }}
                            spellCheck={false}
                            autoCorrect="off"
                            autoCapitalize="off"
                            autoComplete="off"
                            style={{
                                flex: 1,
                                minHeight: 550,
                                overflowY: "auto",
                                resize: "none",
                                padding: "10px 12px",
                                borderRadius: 8,
                                border: jsonErr ? "1px solid #ff4d4f" : "1px solid #d9d9d9",
                                boxShadow: jsonErr ? "0 0 0 2px rgba(255,77,79,0.2)" : "none",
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
