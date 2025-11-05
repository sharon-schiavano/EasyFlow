import React, { useEffect, useState } from "react";
import { Card, Button, Input, message } from "antd";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../lib/api";

const TaskDefinitionEditor: React.FC = () => {
  const { name } = useParams();
  const navigate = useNavigate();
  const [jsonText, setJsonText] = useState("{\n  \n}");
  const [oldDef, setOldDef] = useState("");

  useEffect(() => {
    if (name) {
      api.get(`/metadata/taskdefs/${name}`)
        .then((res) => {
          setJsonText(JSON.stringify(res.data, null, 2));
          setOldDef(JSON.stringify(res.data, null, 2));
        })
        .catch(() => message.warning("Impossibile caricare il task selezionato"));
    } else {
      // Template per un nuovo task
      setJsonText(
        JSON.stringify(
          {
            name: "",
            description: "Edit or extend this sample task",
            retryCount: 3,
            timeoutSeconds: 3600,
            timeoutPolicy: "TIME_OUT_WF",
            retryLogic: "FIXED",
            ownerEmail: "",
          },
          null,
          2
        )
      );
    }
  }, [name]);

  const handleSave = () => {
    sessionStorage.setItem("task_old", oldDef || "{}");
    sessionStorage.setItem("task_new", jsonText);
    sessionStorage.setItem("task_name", name || "new_task");
    navigate("/definitions/tasks/diff");
  };

  return (
    <Card
      title={name ? `Edit Task: ${name}` : "New Task Definition"}
      extra={<Button type="primary" onClick={handleSave}>Save</Button>}
    >
      <Input.TextArea
        value={jsonText}
        onChange={(e) => setJsonText(e.target.value)}
        autoSize={{ minRows: 20 }}
        style={{
          fontFamily: "Consolas, monospace",
          fontSize: 13,
        }}
      />
    </Card>
  );
};

export default TaskDefinitionEditor;
