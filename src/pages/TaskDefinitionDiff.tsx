import React from "react";
import { Card, Button, Space, message } from "antd";
import { useNavigate } from "react-router-dom";
import ReactDiffViewer from "react-diff-viewer-continued";
import { api } from "../lib/api";

const TaskDefinitionDiff: React.FC = () => {
  const navigate = useNavigate();

  const oldDef = sessionStorage.getItem("task_old") || "{}";
  const newDef = sessionStorage.getItem("task_new") || "{}";
  const taskName = sessionStorage.getItem("task_name") || "new_task";

  const isEditMode = !!oldDef && oldDef !== "{}";

  // 🔧 Normalizza il formato per Conductor
  const normalizeTaskDef = (data: any) => ({
    name: data.name || "new_task",
    description: data.description || "",
    retryCount: Number(data.retryCount ?? 1),
    timeoutSeconds: Number(data.timeoutSeconds ?? 3600),
    inputKeys: Array.isArray(data.inputKeys) ? data.inputKeys : [],
    outputKeys: Array.isArray(data.outputKeys) ? data.outputKeys : [],
    timeoutPolicy: data.timeoutPolicy || "TIME_OUT_WF",
    retryLogic: data.retryLogic || "FIXED",
    retryDelaySeconds: Number(data.retryDelaySeconds ?? 60),
    responseTimeoutSeconds: Number(data.responseTimeoutSeconds ?? 600),
    rateLimitPerFrequency: Number(data.rateLimitPerFrequency ?? 0),
    rateLimitFrequencyInSeconds: Number(data.rateLimitFrequencyInSeconds ?? 1),
    ownerEmail: data.ownerEmail || "system@local",
  });

  // 💾 Salvataggio con distinzione tra create/edit
  const handleConfirmSave = async () => {
    try {
      const parsed = JSON.parse(newDef);
      const normalized = normalizeTaskDef(parsed);

      if (!normalized.name || typeof normalized.name !== "string" || normalized.name.trim() === "") {
        message.error("❌ Il task deve avere un nome valido!");
        return;
      }

      console.log("📤 Saving task to Conductor:", normalized);

      if (isEditMode) {
        // 🔁 Modalità modifica: prova update
        try {
          await api.put(`/metadata/taskdefs/${normalized.name}`, normalized);
          message.success("🔄 Task aggiornato su Conductor!");
        } catch (putError: any) {
          // fallback su POST se PUT non supportato
          if (putError.response?.status === 415 || putError.response?.status === 400) {
            console.warn("PUT non accettato, ritento con POST...");
            await api.post("/metadata/taskdefs", [normalized]);
            message.success("✅ Task aggiornato (POST fallback)!");
          } else {
            throw putError;
          }
        }
      } else {
        // ✨ Modalità creazione
        await api.post("/metadata/taskdefs", [normalized]);
        message.success("✅ Nuovo task creato su Conductor!");
      }

      navigate("/definitions?tab=tasks");
    } catch (err: any) {
      console.error("❌ Errore nel salvataggio del task:", err);
      const errorMsg =
        err.response?.data?.message ||
        err.response?.statusText ||
        err.message ||
        "Errore sconosciuto";
      message.error(`Errore nel salvataggio del task: ${errorMsg}`);
    }
  };

  return (
    <Card
      title={isEditMode ? `Review Changes: ${taskName}` : `Create New Task`}
      extra={
        <Space>
          <Button type="primary" onClick={handleConfirmSave}>
            {isEditMode ? "Confirm & Save" : "Create Task"}
          </Button>
          <Button onClick={() => navigate(-1)}>Cancel</Button>
        </Space>
      }
    >
      {isEditMode ? (
        <ReactDiffViewer
          oldValue={oldDef}
          newValue={newDef}
          splitView
          leftTitle="Current Definition"
          rightTitle="Updated Definition"
          styles={{
            variables: {
              light: {
                addedBackground: "#e6ffed",
                removedBackground: "#ffebe9",
                diffViewerBackground: "#fff",
              },
            },
          }}
        />
      ) : (
        <pre
          style={{
            background: "#f7f7f7",
            padding: "12px",
            borderRadius: 6,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
          }}
        >
          {newDef}
        </pre>
      )}
    </Card>
  );
};

export default TaskDefinitionDiff;
