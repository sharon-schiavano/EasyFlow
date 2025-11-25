import React from "react";
import { Tag, Typography, Tooltip } from "antd";
import dayjs from "dayjs";
import type { Task } from "../components/WorkflowExecutionDiagram";

const { Text } = Typography;

const StatusTag: React.FC<{ status: string }> = ({ status }) => {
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

const TimelineTab: React.FC<{ tasks: Task[] }> = ({ tasks }) => {
  if (!tasks || tasks.length === 0) {
    return (
      <div style={{ padding: "24px", textAlign: "center" }}>
        <Text type="secondary">No tasks to display</Text>
      </div>
    );
  }

  // Filtra e ordina i task per startTime
  const validTasks = tasks.filter((task) => task.startTime);
  const sortedTasks = [...validTasks].sort((a, b) => {
    const aTime = a.startTime || 0;
    const bTime = b.startTime || 0;
    return aTime - bTime;
  });

  if (sortedTasks.length === 0) {
    return (
      <div style={{ padding: "24px", textAlign: "center" }}>
        <Text type="secondary">No tasks with start time</Text>
      </div>
    );
  }

  // Calcola il range temporale
  const firstStart = Math.min(...sortedTasks.map((t) => t.startTime || 0));
  const lastEnd = Math.max(
    ...sortedTasks.map((t) => t.endTime || t.startTime || 0)
  );
  const totalDuration = lastEnd - firstStart;

  const formatDuration = (start?: number, end?: number) => {
    if (!start) return "";
    const endMs = end || Date.now();
    const duration = endMs - start;
    const seconds = Math.floor(duration / 1000);
    if (seconds < 60) return `${seconds}s`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
    const hours = Math.floor(minutes / 60);
    return `${hours}h ${minutes % 60}m`;
  };

  const getBarColor = (status: string) => {
    const colorMap: Record<string, string> = {
      COMPLETED: "#52c41a",
      COMPLETED_WITH_ERRORS: "#fa8c16",
      RUNNING: "#1890ff",
      IN_PROGRESS: "#1890ff",
      FAILED: "#ff4d4f",
      TERMINATED: "#ff4d4f",
      TIMED_OUT: "#ff4d4f",
      PAUSED: "#fa8c16",
      SCHEDULED: "#13c2c2",
      CANCELED: "#d9d9d9",
    };
    return colorMap[status] || "#d9d9d9";
  };

  return (
    <div style={{ padding: "24px" }}>
      {/* Header con timeline */}
      <div style={{ marginBottom: "24px" }}>
        <Text strong>Task Execution Timeline</Text>
        <div style={{ marginTop: "8px" }}>
          <Text type="secondary">
            Start: {dayjs(firstStart).format("YYYY-MM-DD HH:mm:ss")} | End:{" "}
            {dayjs(lastEnd).format("YYYY-MM-DD HH:mm:ss")} | Total Duration:{" "}
            {formatDuration(firstStart, lastEnd)}
          </Text>
        </div>
      </div>

      {/* Time markers */}
      <div style={{ marginBottom: "12px", marginLeft: "200px" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: "11px",
            color: "#999",
            paddingRight: "20px",
          }}
        >
          {[0, 25, 50, 75, 100].map((percent) => {
            const time = firstStart + (totalDuration * percent) / 100;
            return (
              <div key={percent} style={{ textAlign: "center" }}>
                {dayjs(time).format("HH:mm:ss")}
              </div>
            );
          })}
        </div>
        <div
          style={{
            height: "1px",
            background: "#e8e8e8",
            position: "relative",
            marginTop: "4px",
          }}
        >
          {[25, 50, 75].map((percent) => (
            <div
              key={percent}
              style={{
                position: "absolute",
                left: `${percent}%`,
                top: "-3px",
                width: "1px",
                height: "7px",
                background: "#d9d9d9",
              }}
            />
          ))}
        </div>
      </div>

      {/* Gantt bars */}
      <div style={{ maxHeight: "600px", overflowY: "auto" }}>
        {sortedTasks.map((task, index) => {
          const start = task.startTime || 0;
          const end = task.endTime || Date.now();
          const leftPercent = ((start - firstStart) / totalDuration) * 100;
          const widthPercent = ((end - start) / totalDuration) * 100;

          return (
            <div
              key={task.taskId}
              style={{
                display: "flex",
                alignItems: "center",
                marginBottom: "12px",
                minHeight: "40px",
              }}
            >
              {/* Task name */}
              <div
                style={{
                  width: "200px",
                  paddingRight: "16px",
                  fontSize: "13px",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                <Tooltip title={task.referenceTaskName}>
                  <Text strong>{task.referenceTaskName}</Text>
                </Tooltip>
                <div>
                  <Text type="secondary" style={{ fontSize: "11px" }}>
                    {task.taskType}
                  </Text>
                </div>
              </div>

              {/* Gantt bar container */}
              <div
                style={{
                  flex: 1,
                  position: "relative",
                  height: "36px",
                  background: index % 2 === 0 ? "#fafafa" : "#ffffff",
                  border: "1px solid #f0f0f0",
                  borderRadius: "4px",
                }}
              >
                {/* Gantt bar */}
                <Tooltip
                  title={
                    <div>
                      <div>
                        <strong>{task.referenceTaskName}</strong>
                      </div>
                      <div>Status: {task.status}</div>
                      <div>
                        Start: {dayjs(start).format("YYYY-MM-DD HH:mm:ss")}
                      </div>
                      <div>End: {dayjs(end).format("YYYY-MM-DD HH:mm:ss")}</div>
                      <div>Duration: {formatDuration(start, end)}</div>
                      {task.reasonForIncompletion && (
                        <div style={{ color: "#ff4d4f", marginTop: "4px" }}>
                          Error: {task.reasonForIncompletion}
                        </div>
                      )}
                    </div>
                  }
                >
                  <div
                    style={{
                      position: "absolute",
                      left: `${leftPercent}%`,
                      width: `${Math.max(widthPercent, 0.5)}%`,
                      height: "100%",
                      background: getBarColor(task.status),
                      borderRadius: "4px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: "pointer",
                      transition: "all 0.2s",
                      boxShadow: "0 2px 4px rgba(0,0,0,0.1)",
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.opacity = "0.8";
                      e.currentTarget.style.transform = "scaleY(1.1)";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.opacity = "1";
                      e.currentTarget.style.transform = "scaleY(1)";
                    }}
                  >
                    {widthPercent > 5 && (
                      <Text
                        style={{
                          color: "white",
                          fontSize: "11px",
                          fontWeight: 500,
                          textShadow: "0 1px 2px rgba(0,0,0,0.3)",
                        }}
                      >
                        {formatDuration(start, end)}
                      </Text>
                    )}
                  </div>
                </Tooltip>
              </div>

              {/* Status tag */}
              <div style={{ marginLeft: "12px", minWidth: "120px" }}>
                <StatusTag status={task.status} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Legend */}
      <div
        style={{
          marginTop: "24px",
          paddingTop: "16px",
          borderTop: "1px solid #f0f0f0",
        }}
      >
        <Text type="secondary" style={{ fontSize: "12px" }}>
          Legend:
        </Text>
        <div style={{ display: "flex", gap: "16px", marginTop: "8px" }}>
          {[
            { status: "COMPLETED", label: "Completed" },
            { status: "IN_PROGRESS", label: "In Progress" },
            { status: "FAILED", label: "Failed" },
            { status: "COMPLETED_WITH_ERRORS", label: "With Errors" },
          ].map(({ status, label }) => (
            <div
              key={status}
              style={{ display: "flex", alignItems: "center", gap: "8px" }}
            >
              <div
                style={{
                  width: "16px",
                  height: "16px",
                  background: getBarColor(status),
                  borderRadius: "2px",
                }}
              />
              <Text style={{ fontSize: "12px" }}>{label}</Text>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default TimelineTab;