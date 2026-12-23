import cors from "cors";
import express, { type Express } from "express";
import { executeCommand, type Deps } from "./ask";
import { definition } from "./definition";

export function createApp(deps: Deps): Express {
    const app = express();
    app.use(cors());
    app.get(["/", "/bot_definition"], (_req, res) => {
        res.json(definition);
    });
    app.post("/execute_command", express.text({ type: "*/*" }), (req, res) => {
        executeCommand(req, res, deps).catch((err) => {
            console.error("The command failed:", err);
            if (!res.headersSent) res.status(500).send("Something went wrong");
        });
    });
    return app;
}
