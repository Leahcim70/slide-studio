import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { loadConfig } from "../lib/config";
import { llmChat } from "../lib/pipeline/llm";

test("loadConfig: the environment sets server and models, one step can differ", () => {
  const c = loadConfig("/nonexistent/config.yaml", {LLM_BASE_URL: "http://localhost:9000", LLM_MODEL: "a", LLM_MODEL_VISION_QA: "b"});
  assert.equal(c.llm.base_url, "http://localhost:9000");
  assert.deepEqual([c.models.storyline, c.models.spec, c.models.vision_qa], ["a", "a", "b"]);
  assert.equal(loadConfig("/nonexistent/config.yaml", {}).models.storyline, "qwen4");
});

test("llmChat: sends an OpenAI-style request to llama-server and joins the streamed answer", async () => {
  let seen: Record<string, any> = {};
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", chunk => body += chunk).on("end", () => {
      seen = {url: req.url, ...JSON.parse(body)};
      const event = (delta: object, finish_reason: string | null = null) => `data: ${JSON.stringify({choices: [{delta, finish_reason}]})}\n\n`;
      res.end(event({reasoning_content: "hm"}) + event({content: '{"a":'}) + event({content: "1}"}) + event({}, "stop") + "data: [DONE]\n\n");
    });
  }).listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  const config = loadConfig("/nonexistent/config.yaml", {LLM_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, LLM_MODEL: "m"});
  try {
    assert.equal(await llmChat(config)("vision_qa", {system: "s", user: "u", schema: {type: "object"}, images: ["AAAA"]}), '{"a":1}');
  } finally { server.closeAllConnections(); server.close(); }
  assert.equal(seen.url, "/v1/chat/completions");
  assert.equal(seen.model, "m");
  assert.equal(seen.chat_template_kwargs.enable_thinking, false);
  assert.deepEqual(seen.response_format.json_schema.schema, {type: "object"});
  assert.equal(seen.messages[1].content[1].image_url.url, "data:image/png;base64,AAAA");
  assert.throws(() => llmChat(loadConfig("/nonexistent/config.yaml", {LLM_BASE_URL: "http://example.com"})), /diesem Rechner/);
});
