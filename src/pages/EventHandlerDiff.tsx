import React from "react";
import { Card, Button, Space, message } from "antd";
import { useNavigate } from "react-router-dom";
import ReactDiffViewer from "react-diff-viewer-continued";
import { api } from "../lib/api";

const EventHandlerDiff: React.FC = () => {
  const navigate = useNavigate();

  const oldDef = sessionStorage.getItem("event_old") || "{}";
  const newDef = sessionStorage.getItem("event_new") || "{}";
  const eventName = sessionStorage.getItem("event_name") || "new_event";

  const isEdit = !!oldDef && oldDef !== "{}";

  const handleConfirmSave = async () => {
    try {
      const parsed = JSON.parse(newDef);
      if (!parsed.name) {
        message.error("L'evento deve avere un nome");
        return;
      }

      if (isEdit) {
        await api.put("/event", parsed);
        message.success("Event handler aggiornato!");
      } else {
        await api.post("/event", parsed);
        message.success("Nuovo event handler creato!");
      }

      navigate("/definitions?tab=event-handlers");
    } catch (err: any) {
      console.error(err);
      message.error(
        err.response?.data?.message ||
          "Errore nel salvataggio dell'event handler"
      );
    }
  };

  return (
    <Card
      title={
        isEdit ? `Review Changes: ${eventName}` : `Create New Event Handler`
      }
      extra={
        <Space>
          <Button type="primary" onClick={handleConfirmSave}>
            {isEdit ? "Confirm & Save" : "Create"}
          </Button>
          <Button onClick={() => navigate(-1)}>Cancel</Button>
        </Space>
      }
    >
      {isEdit ? (
        <ReactDiffViewer
          oldValue={oldDef}
          newValue={newDef}
          splitView
          leftTitle="Current Definition"
          rightTitle="Updated Definition"
        />
      ) : (
        <pre
          style={{
            background: "#f8f8f8",
            padding: 12,
            borderRadius: 6,
            whiteSpace: "pre-wrap",
          }}
        >
          {newDef}
        </pre>
      )}
    </Card>
  );
};

export default EventHandlerDiff;
