import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import TestPanel from "./TestPanel";

afterEach(() => { delete global.fetch; });
const mockResponse = data => ({ ok: true, json: async () => data });
test("an interrupted run shows completed cases and offers no hint for the partial result", async () => {
  global.fetch = jest.fn().mockResolvedValue({ok:false,json:async () => ({
    error:"Execution unavailable.",partial:{total:2,results:[{passed:true,actual:"1"}]}
  })});
  render(<TestPanel lang="Python" editorRef={{current:{getValue:()=>"print(1)"}}} invalidateTests={{current:null}} />);
  fireEvent.click(screen.getByText("Add case"));
  fireEvent.click(screen.getByText("Run tests"));
  await screen.findByText(/Incomplete run/);
  expect(screen.getByText(/Case 1 · Passed/)).toBeInTheDocument();
  expect(screen.queryByText("Get AI hint")).toBeNull();
});
const report = {
  results: [{ passed: false, actual: "3" }], passed: 0, total: 1, failedCase: 1, sessionId: "attempt"
};

test("room members resume, follow broadcasts and preserve local drafts without overwriting code", async () => {
  const listeners = {};
  const socket = {
    on: (name, fn) => {listeners[name] = fn;},
    off: name => {delete listeners[name];}
  };
  let code = "print(3)";
  let data = {...report, lang:"Python", code, problem:"Sum", cases:[{input:"3",expected:"6"}],
    expiresAt:new Date(Date.now()+3600000).toISOString(),
    hints:[{level:1,hint:"First",source:{id:"KB002",title:"Range"}}]};
  const invalidateTests = {current:null};
  global.fetch = jest.fn(async (url, options) => {
    if (url.endsWith("/hints/next")) {
      const hint = {...data.hints[0],level:2,hint:"Second"};
      data = {...data,hints:[...data.hints,hint]};
      return mockResponse(hint);
    }
    return mockResponse(data);
  });
  render(<TestPanel lang="Python" editorRef={{current:{getValue:()=>code}}} roomId="room"
    socket={socket} invalidateTests={invalidateTests} />);
  await screen.findByText("Hint 1");
  expect(screen.getByText("Run tests")).toBeDisabled();
  expect(screen.getByLabelText("Expected output 1")).toHaveValue("6");
  fireEvent.click(screen.getByLabelText(/send this shared code/));
  fireEvent.click(screen.getByText("Next hint"));
  await screen.findByText("Hint 2");
  const [url,opts] = global.fetch.mock.calls[1];
  expect(url).toMatch(/debug\/room\/hints\/next$/);
  expect(JSON.parse(opts.body)).toEqual({sessionId:"attempt",consent:true,seen:1});
  data = {...data,hints:[...data.hints,{...data.hints[0],level:3,hint:"Third"}]};
  await act(async () => listeners["room-hints-changed"]({roomId:"room"}));
  await screen.findByText("Hint 3");
  code = "print(4)";
  act(() => invalidateTests.current());
  expect(screen.queryByText("Hint 3")).toBeNull();
  expect(screen.getByText(/Last tested snapshot/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Expected output 1"),{target:{value:"7"}});
  data = null;
  await act(async () => listeners["room-hints-changed"]({roomId:"room"}));
  await waitFor(() => expect(screen.queryByText(/Last tested snapshot/)).toBeNull());
  expect(screen.getByLabelText("Expected output 1")).toHaveValue("7");
});

test("shared runs require permission and send the current test to the room endpoint", async () => {
  global.fetch = jest.fn(async (url,options) => mockResponse(options.method === "POST"
    ? {passed:1, total:1, results:[{passed:true,actual:"6"}], sessionId:null, hints:[]} : null));
  render(<TestPanel lang="Python" editorRef={{current:{getValue:()=>"print(6)"}}}
    roomId="room" invalidateTests={{current:null}} />);
  fireEvent.change(screen.getByLabelText("Expected output 1"),{target:{value:"6"}});
  fireEvent.click(screen.getByLabelText(/run this code on Judge0/));
  fireEvent.click(screen.getByText("Run tests"));
  await screen.findByText("1/1 passed");
  expect(global.fetch.mock.calls[1][0]).toMatch(/debug\/room\/tests\/run$/);
  expect(JSON.parse(global.fetch.mock.calls[1][1].body)).toMatchObject({share:true,code:"print(6)"});
});

test("tests use an editor snapshot, hints require consent and edits hide stale results", async () => {
  const invalidateTests = { current: null };
  global.fetch = jest.fn().mockResolvedValueOnce(mockResponse(report));
  render(<TestPanel lang="Python" editorRef={{ current: {getValue: () => "print(3)"} }} invalidateTests={invalidateTests} />);
  fireEvent.change(screen.getByLabelText("Expected output 1"), {target: {value: "6"}});
  fireEvent.click(screen.getByText("Add case"));
  fireEvent.click(screen.getByText("Remove 2"));
  fireEvent.click(screen.getByText("Run tests"));
  const button = await screen.findByText("Get AI hint");
  expect(button).toBeDisabled();
  expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({
    code: "print(3)", lang: "Python", cases: [{input:"", expected:"6"}], problem:""
  });
  fireEvent.click(screen.getByRole("checkbox"));
  for (let level = 1; level <= 3; level++) {
    global.fetch.mockResolvedValueOnce(mockResponse({ level, hint:"Try " + level, source: {id:"KB001", title:"Index"} }));
    fireEvent.click(screen.getByText(level === 1 ? "Get AI hint" : "Next hint"));
    await screen.findByText("Hint " + level);
    expect(JSON.parse(global.fetch.mock.calls[level][1].body)).toEqual({
      sessionId:"attempt", seen:level - 1, consent:true
    });
  }
  expect(screen.queryByText("Next hint")).toBeNull();
  act(() => invalidateTests.current());
  expect(screen.queryByText("Hint 1")).toBeNull();
  expect(screen.getByLabelText("Expected output 1").value).toBe("6");
});

test("an edited run restores confirmed hints, requires fresh consent and supports a manual restart", async () => {
  const invalidateTests = { current: null };
  let code = "print(3)";
  const first = {level:1, hint:"Check the range", source:{id:"KB002", title:"Bounds"}};
  global.fetch = jest.fn()
    .mockResolvedValueOnce(mockResponse(report))
    .mockResolvedValueOnce(mockResponse(first))
    .mockResolvedValueOnce(mockResponse({...report, sessionId:"second", hints:[first], progression:"continued"}))
    .mockResolvedValueOnce(mockResponse({...first, level:2, hint:"Trace the range"}))
    .mockResolvedValueOnce(mockResponse({...report, sessionId:"third", hints:[]}));
  render(<TestPanel lang="Python" editorRef={{current:{getValue: () => code}}} invalidateTests={invalidateTests} />);
  fireEvent.click(screen.getByText("Run tests"));
  fireEvent.click(await screen.findByRole("checkbox"));
  fireEvent.click(screen.getByText("Get AI hint"));
  await screen.findByText("Hint 1");
  code = "print( 3 )";
  act(() => invalidateTests.current());
  expect(screen.queryByText("Hint 1")).toBeNull();
  fireEvent.click(screen.getByText("Run tests"));
  expect(await screen.findByText("Next hint")).toBeDisabled();
  const sent = i => JSON.parse(global.fetch.mock.calls[i][1].body);
  expect(sent(2)).toMatchObject({code, previousSessionId:"attempt", seen:1});
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByText("Next hint"));
  await screen.findByText("Hint 2");
  expect(sent(3)).toEqual({sessionId:"second", seen:1, consent:true});
  fireEvent.click(screen.getByText("Rerun and restart hints"));
  expect(await screen.findByText("Get AI hint")).toBeDisabled();
  expect(sent(4)).toMatchObject({previousSessionId:"second", seen:0});
  expect(screen.queryByText("Hint 1")).toBeNull();
});

test("an edit cancels pending tests and ignores stale results", async () => {
  const invalidateTests = { current: null };
  let finish;
  global.fetch = jest.fn(() => new Promise(resolve => { finish = resolve; }));
  render(<TestPanel lang="Python" editorRef={{current:{getValue: () => "print(1)"}}} invalidateTests={invalidateTests} />);
  fireEvent.click(screen.getByText("Run tests"));
  act(() => invalidateTests.current());
  expect(global.fetch.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => finish(mockResponse(report)));
  expect(screen.queryByText("Get AI hint")).toBeNull();
});
