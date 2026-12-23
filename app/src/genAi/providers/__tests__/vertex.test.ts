import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolDefinition } from "../../../tools/types";
import { ImageDownloadError } from "../../../utils/image-download";
import type { GenAiConfig } from "../../types";
import { VertexGenAi } from "../vertex";

vi.mock("../../../utils/google", () => ({
  getCredentials: vi.fn().mockResolvedValue({}),
}));

const mockChat = {
  sendMessage: vi.fn().mockResolvedValue({
    response: {
      candidates: [
        {
          finishReason: "STOP",
          content: {
            parts: [{ text: "Response from Vertex AI" }],
          },
        },
      ],
    },
  }),
};

const mockGetGenerativeModel = vi.fn();

vi.mock("@google-cloud/vertexai", () => {
  class MockVertexAI {
    getGenerativeModel = mockGetGenerativeModel;
  }

  return {
    VertexAI: MockVertexAI,
    FinishReason: {
      STOP: "STOP",
    },
    ClientError: class ClientError extends Error {},
  };
});

const { mockImageToBase64 } = vi.hoisted(() => ({
  mockImageToBase64: vi.fn(),
}));
vi.mock("../../../utils", () => ({ imageToBase64: mockImageToBase64 }));

describe("VertexGenAi", () => {
  const config: GenAiConfig = {
    provider: "vertex",
    apiEndpoint: "endpoint",
    projectId: "project-1",
    locationId: "us-central1",
    modelId: "gemini-3.5-flash",
    maxOutputTokens: 1000,
    systemInstruction: "You are a helpful assistant.",
  };

  const mockModel = {
    startChat: vi.fn().mockReturnValue(mockChat),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetGenerativeModel.mockReturnValue(mockModel);
  });

  it("should throw error if generate is called before init", async () => {
    const provider = new VertexGenAi(config);
    await expect(provider.generate({ text: "Hello" })).rejects.toThrow(
      "AI API not initialized",
    );
  });

  it("should initialize and generate content successfully", async () => {
    mockChat.sendMessage.mockResolvedValueOnce({
      response: {
        candidates: [
          {
            finishReason: "STOP",
            content: {
              parts: [{ text: "Response from Vertex AI" }],
            },
          },
        ],
      },
    });

    const provider = new VertexGenAi(config);
    await provider.init();
    const response = await provider.generate({ text: "Hello" });

    expect(response.content).toBe("Response from Vertex AI");
  });

  it.each([
    ["too_large", "larger than the 10 MB limit"],
    ["timeout", "download timed out"],
  ] as const)(
    "should still reply when an image is skipped (%s)",
    async (reason, description) => {
      mockImageToBase64
        .mockRejectedValueOnce(new ImageDownloadError(reason))
        .mockResolvedValueOnce("aW1n");
      const provider = new VertexGenAi(config);
      await provider.init();

      const response = await provider.generate({
        text: "What is this?",
        files: [
          { uri: "https://cdn.example/big.png", mimeType: "image/png" },
          { uri: "https://cdn.example/ok.png", mimeType: "image/png" },
        ],
      });

      expect(response.content).toBe("Response from Vertex AI");
      const [parts] = mockChat.sendMessage.mock.calls[0];
      expect(parts).toEqual([
        { inlineData: { data: "aW1n", mimeType: "image/png" } },
        { text: expect.stringContaining("What is this?") },
      ]);
      expect(parts[1].text).toContain(description);
    },
  );

  it("should execute tool calls and pass responses back to chat in VertexGenAi", async () => {
    const mockToolExecute = vi.fn().mockResolvedValue({ channelCount: 5 });
    const dummyTool: ToolDefinition = {
      name: "discord_list_channels",
      description: "List channels",
      parameters: { type: "OBJECT", properties: {} },
      execute: mockToolExecute,
    };

    // First call returns functionCall, second call returns final text
    mockChat.sendMessage
      .mockResolvedValueOnce({
        response: {
          candidates: [
            {
              finishReason: "STOP",
              content: {
                parts: [
                  {
                    functionCall: {
                      name: "discord_list_channels",
                      args: {},
                    },
                  },
                ],
              },
            },
          ],
        },
      })
      .mockResolvedValueOnce({
        response: {
          candidates: [
            {
              finishReason: "STOP",
              content: {
                parts: [{ text: "Found 5 channels in this server." }],
              },
            },
          ],
        },
      });

    const provider = new VertexGenAi(config);
    await provider.init();
    const response = await provider.generate({
      text: "How many channels?",
      tools: [dummyTool],
      toolContext: { botId: "bot123" },
    });

    expect(mockToolExecute).toHaveBeenCalledWith({}, { botId: "bot123" });
    expect(mockChat.sendMessage).toHaveBeenCalledTimes(2);
    expect(response.content).toBe("Found 5 channels in this server.");
  });

  it("should send temperature and topP in generationConfig when set", async () => {
    const provider = new VertexGenAi({
      ...config,
      temperature: 0.9,
      topP: 0.8,
    });
    await provider.init();

    expect(mockGetGenerativeModel).toHaveBeenCalledWith(
      expect.objectContaining({
        generationConfig: {
          maxOutputTokens: 1000,
          temperature: 0.9,
          topP: 0.8,
        },
      }),
    );
  });

  it("should send temperature in the tool-calling model generationConfig", async () => {
    mockChat.sendMessage.mockResolvedValueOnce({
      response: {
        candidates: [
          { finishReason: "STOP", content: { parts: [{ text: "done" }] } },
        ],
      },
    });
    const tool: ToolDefinition = {
      name: "noop",
      description: "noop",
      parameters: { type: "object", properties: {} },
      execute: vi.fn(),
    } as unknown as ToolDefinition;

    const provider = new VertexGenAi({ ...config, temperature: 0.3 });
    await provider.init();
    mockGetGenerativeModel.mockClear();
    await provider.generate({ text: "Hello", tools: [tool] });

    expect(mockGetGenerativeModel).toHaveBeenCalledWith(
      expect.objectContaining({
        generationConfig: { maxOutputTokens: 1000, temperature: 0.3 },
      }),
    );
  });

  it("should omit temperature and topP from generationConfig when unset", async () => {
    const provider = new VertexGenAi(config);
    await provider.init();

    expect(mockGetGenerativeModel).toHaveBeenCalledWith(
      expect.objectContaining({
        generationConfig: { maxOutputTokens: 1000 },
      }),
    );
  });
});
