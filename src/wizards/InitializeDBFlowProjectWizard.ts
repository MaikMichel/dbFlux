
import { commands, workspace } from "vscode";
import { getWorkspaceRootPath } from "../helper/utilities";
import { State } from "../provider/GenerateDBFlowProjectProvider";
import { getAvailableProjectTypes } from "./InitializeProjectWizard";
import { MultiStepInput } from "./InputFlowAction";
import * as path from "path";
import * as dotenv from "dotenv";
import { readEnvFile } from "../helper/EnvFile";
import { REST_CREDENTIALS, RestCredentials, restUsesOauth } from "../helper/RestSettings";
import { resolveRestUrls, splitRestUrls } from "../helper/RestUrls";


export async function initializeDBFlowProjectWizard() : Promise<State> {

  const ws = getWorkspaceRootPath();

  async function collectInputs() {
    const state = {} as Partial<State>;
    const applyEnv = { parsed: readEnvFile(path.join(ws, "apply.env")).values };
    const buildEnv = dotenv.config({ path: path.join(ws, "build.env")});

    state.title      = 'Initialize dbFlow Project';
    state.totalSteps = 17;

    state.connMode         = applyEnv.parsed?.CONN_MODE || "SQLNET";
    state.projectName      = buildEnv.parsed?.PROJECT;
    state.projectType      = buildEnv.parsed?.PROJECT_MODE;
    state.buildBranch      = buildEnv.parsed?.BUILD_BRANCH;
    // state.createChangelogs = buildEnv.parsed?.CHANGELOG_SCHEMA?"Yes":"No";
    state.changeLogSchema  = buildEnv.parsed?.CHANGELOG_SCHEMA;

    state.dbConnection = applyEnv.parsed?.DB_TNS;
    state.dbAdminUser  = applyEnv.parsed?.DB_ADMIN_USER;
    state.dbAppUser    = applyEnv.parsed?.DB_APP_USER;
    state.depotPath    = applyEnv.parsed?.DEPOT_PATH;
    state.stageBranch  = applyEnv.parsed?.STAGE;
    state.logtopath    = applyEnv.parsed?.LOG_PATH;

    state.restWorkspace = applyEnv.parsed?.REST_WORKSPACE || "";
    state.restAppSchema = applyEnv.parsed?.REST_APP_SCHEMA || "";
    state.restAppIdMap  = applyEnv.parsed?.REST_APP_ID_MAP || "";
    state.restUsesOauth = restUsesOauth(applyEnv.parsed?.REST_USES_OAUTH) ? "TRUE" : "FALSE";


    const urls = { restSqlUrl: applyEnv.parsed?.REST_SQL_URL || "", restOauthTokenUrl: applyEnv.parsed?.REST_OAUTH_TOKEN_URL || "" };
    state.restUrlPrefix = splitRestUrls(urls).prefix;
    // no step asks for the alias: the one of the URLs, else the workspace
    const alias = splitRestUrls(urls).alias;
    const shown = { restUrlPrefix: state.restUrlPrefix, restOrdsAlias: alias ?? "" };

    await MultiStepInput.run(input => inputProjectName(input, state));

    if (state.connMode === "REST") {
      Object.assign(state, resolveRestUrls(urls, shown, { restUrlPrefix: state.restUrlPrefix, restOrdsAlias: alias ?? state.restWorkspace! }, state.restUsesOauth === "TRUE"));
    }

    return state as State;
  }

  async function inputProjectName(input: MultiStepInput, state: Partial<State>) {
    state.projectName = await input.showInputBox({
      title:        state.title!,
      step:         1,
      totalSteps:   state.totalSteps!,
      value:        state.projectName || workspace.name!,
      prompt:       'Choose a Name for your project, this will be part of schema name[s] -',
      validate:     validateRequiredValueOnlyNumbersAlphaUScore,
      shouldResume: shouldResume
    });

    return (input: MultiStepInput) => pickConnectionMode(input, state);
  }

  async function pickConnectionMode(input: MultiStepInput, state: Partial<State>) {
    const modes = [{label: "SQLNET"}, {label: "REST"}];
    const currentMode = modes.find(m => m.label === (state.connMode || "SQLNET")) || modes[0];

    state.connMode = await input.showQuickPick({
      title:         state.title!,
      step:          2,
      totalSteps:    state.totalSteps!,
      placeholder:   'Pick a connection mode',
      items:         modes,
      activeItem:    currentMode,
      shouldResume:  shouldResume,
      canSelectMany: false
    }).then(value => value.label);

    if (state.connMode === "REST") {
      state.totalSteps = 13;
      commands.executeCommand('dbFlux.showRESTCompileGuide');
      return (input: MultiStepInput) => inputRestWorkspace(input, state);
    }
    return (input: MultiStepInput) => pickProjectType(input, state);
  }

  // REST-specific steps

  async function inputRestWorkspace(input: MultiStepInput, state: Partial<State>) {
    state.restWorkspace = await input.showInputBox({
      title:        state.title!,
      step:         3,
      totalSteps:   state.totalSteps!,
      value:        state.restWorkspace || state.projectName || '',
      prompt:       'Enter REST target workspace - ',
      validate:     validateValueIsRequiered,
      shouldResume: shouldResume
    });
    return (input: MultiStepInput) => inputRestAppSchema(input, state);
  }

  async function inputRestAppSchema(input: MultiStepInput, state: Partial<State>) {
    state.restAppSchema = await input.showInputBox({
      title:        state.title!,
      step:         4,
      totalSteps:   state.totalSteps!,
      value:        state.restAppSchema || state.projectName || '',
      prompt:       'Enter REST target app schema - ',
      validate:     validateValueIsRequiered,
      shouldResume: shouldResume
    });
    return (input: MultiStepInput) => inputRestUrlPrefix(input, state);
  }

  async function inputRestUrlPrefix(input: MultiStepInput, state: Partial<State>) {
    state.restUrlPrefix = await input.showInputBox({
      title:        state.title!,
      step:         5,
      totalSteps:   state.totalSteps!,
      value:        state.restUrlPrefix || '',
      prompt:       'Enter REST URL prefix (e.g. https://oracleapex.com/ords) - ',
      validate:     validateValueIsRequiered,
      shouldResume: shouldResume
    });
    return (input: MultiStepInput) => inputRestAppIdMap(input, state);
  }

  async function inputRestAppIdMap(input: MultiStepInput, state: Partial<State>) {
    state.restAppIdMap = await input.showInputBox({
      title:        state.title!,
      step:         6,
      totalSteps:   state.totalSteps!,
      value:        state.restAppIdMap || '',
      prompt:       'Enter REST app ID mapping source:target [,source:target] (optional) - ',
      validate:     validateValueNotRequiered,
      shouldResume: shouldResume
    });
    return (input: MultiStepInput) => pickRestCredentials(input, state);
  }

  async function pickRestCredentials(input: MultiStepInput, state: Partial<State>) {
    state.restUsesOauth = await input.showQuickPick({
      title:         state.title!,
      step:          7,
      totalSteps:    state.totalSteps!,
      placeholder:   'Pick the credentials the REST endpoint was installed with',
      items:         REST_CREDENTIALS,
      activeItem:    REST_CREDENTIALS.find(c => c.usesOauth === state.restUsesOauth),
      shouldResume:  shouldResume,
      canSelectMany: false
    }).then(value => (value as RestCredentials).usesOauth);

    if (state.restUsesOauth === "FALSE") {
      return (input: MultiStepInput) => inputRestClientToken(input, state);
    }
    return (input: MultiStepInput) => inputRestOauthBasicB64(input, state);
  }

  async function inputRestOauthBasicB64(input: MultiStepInput, state: Partial<State>) {
    state.restOauthBasicB64 = await input.showInputBox({
      title:        state.title!,
      step:         8,
      totalSteps:   state.totalSteps!,
      value:        state.restOauthBasicB64 || '',
      prompt:       'Enter REST OAuth Basic B64 value (base64-encoded client_id:client_secret) - ',
      validate:     validateValueIsRequiered,
      shouldResume: shouldResume,
      password:     true
    });
    return (input: MultiStepInput) => inputRestClientToken(input, state);
  }

  async function inputRestClientToken(input: MultiStepInput, state: Partial<State>) {
    state.restClientToken = await input.showInputBox({
      title:        state.title!,
      step:         9,
      totalSteps:   state.totalSteps!,
      value:        state.restClientToken || '',
      prompt:       'Enter the client token: the REST_CLIENT_TOKEN value of the install output [leave blank to keep the stored one] - ',
      validate:     validateValueNotRequiered,
      shouldResume: shouldResume,
      password:     true
    });
    return (input: MultiStepInput) => inputPathToDepot(input, state);
  }

  // SQLNET-specific steps

  async function pickProjectType(input: MultiStepInput, state: Partial<State>) {
    const projectTypes = await getAvailableProjectTypes();
    const currentProject = projectTypes.filter(value => {
      return state.projectType ? value.label.charAt(0).toUpperCase() === state.projectType.charAt(0).toUpperCase() : true;
    })[0];

    state.projectType = await input.showQuickPick({
      title:         state.title!,
      step:          3,
      totalSteps:    state.totalSteps!,
      placeholder:  'Pick a type',
      items:         projectTypes,
      activeItem:    currentProject || projectTypes[0],
      shouldResume:  shouldResume,
      canSelectMany: false
    }).then(value => value.label);

    return (input: MultiStepInput) => inputBranchName(input, state);
  }

  async function inputBranchName(input: MultiStepInput, state: Partial<State>) {
    state.buildBranch = await input.showInputBox({
      title:         state.title!,
      step:          4,
      totalSteps:    state.totalSteps!,
      value:         state.buildBranch || 'build',
      prompt:       'When running release tests, what is your prefered branch name? - ',
      validate:      validateRequiredValueOnlyNumbersAlphaUScore,
      shouldResume:  shouldResume
    });

    return (input: MultiStepInput) => inputProcessChangeLogs(input, state);
  }

  async function inputProcessChangeLogs(input: MultiStepInput, state: Partial<State>) {
    const answers = [{label:"Yes"}, {label:"No"}];
    state.createChangelogs = await input.showQuickPick({
      title:          state.title!,
      step:           5,
      totalSteps:     state.totalSteps!,
      items:          answers,
      activeItem:     answers[0],
      placeholder:   'Would you like to process changelogs during deployment?',
      canSelectMany:  false,
      shouldResume:   shouldResume
    }).then(value => value.label);

    if (state.createChangelogs === "Yes") {
      if (state.projectType === "SingleSchema") {
        state.changeLogSchema = state.projectName;
      } else if (state.projectType === "MultiSchema") {
        state.totalSteps!++;
        await inputChangelogSchemaMulti(input, state);
      } else {
        state.totalSteps!++;
        await inputChangelogSchema(input, state);
      }
    }

    return (input: MultiStepInput) => inputConnection(input, state);
  }

  async function inputChangelogSchema(input: MultiStepInput, state: Partial<State>) {
    state.changeLogSchema = await input.showInputBox({
      title:         state.title!,
      step:          6,
      totalSteps:    state.totalSteps!,
      value:         state.changeLogSchema || state.projectName + '_app',
      prompt:       'What is the schema name the changelog is processed with? - ',
      validate:      validateRequiredValueOnlyNumbersAlphaUScore,
      shouldResume:  shouldResume
    });
  }

  async function inputChangelogSchemaMulti(input: MultiStepInput, state: Partial<State>) {
    const answers = [{label:state.projectName+"_data"}, {label:state.projectName+"_logic"}, {label:state.projectName+"_app"}];
    state.changeLogSchema = await input.showQuickPick({
      title:           state.title!,
      step:            6,
      totalSteps:      state.totalSteps!,
      items:           answers,
      activeItem:      answers[0],
      placeholder:    'What is the schema name the changelog is processed with',
      shouldResume:    shouldResume,
      canSelectMany:   false
    }).then(value => value.label);
  }

  async function inputConnection(input: MultiStepInput, state: Partial<State>) {
    state.dbConnection = await input.showInputBox({
      title:        state.title!,
      step:         7,
      totalSteps:   state.totalSteps!,
      value:        state.dbConnection || 'localhost:1521/xepdb1',
      prompt:       'Enter connection string (localhost:1521/xepdb1) - ',
      validate:     validateValueIsRequiered,
      shouldResume: shouldResume
    });

    return (input: MultiStepInput) => inputAdminUserName(input, state);
  }

  async function inputAdminUserName(input: MultiStepInput, state: Partial<State>) {
    state.dbAdminUser = await input.showInputBox({
      title:        state.title!,
      step:         8,
      totalSteps:   state.totalSteps!,
      value:        state.dbAdminUser || 'sys',
      prompt:       'Enter username of admin user (admin, sys) - ',
      validate:     validateValueIsRequiered,
      shouldResume: shouldResume
    });

    return (input: MultiStepInput) => inputAdminUserPwd(input, state);
  }

  async function inputAdminUserPwd(input: MultiStepInput, state: Partial<State>) {
    state.dbAdminPwd = await input.showInputBox({
      title:        state.title!,
      step:         9,
      totalSteps:   state.totalSteps!,
      value:        state.dbAdminPwd || '',
      prompt:       `Enter Password for user ${state.dbAdminUser} [Leave blank and you will be asked for] - `,
      validate:     validateValueNotRequiered,
      shouldResume: shouldResume,
      password:     true
    });

    return (input: MultiStepInput) => inputDeplUserPwd(input, state);
  }

  async function inputDeplUserPwd(input: MultiStepInput, state: Partial<State>) {
    state.dbAppUser = (state.projectType==="SingleSchema")?state.projectName:state.projectName+"_depl";
    state.dbAppPwd = await input.showInputBox({
      title:        state.title!,
      step:         10,
      totalSteps:   state.totalSteps!,
      value:        state.dbAppPwd || '',
      prompt:       `Enter password for deployment_user ${state.dbAppUser} [leave blank and you will be asked for] - `,
      validate:     validateValueNotRequiered,
      shouldResume: shouldResume,
      password:     true
    });

    return (input: MultiStepInput) => inputPathToDepot(input, state);
  }

  // Common steps (SQLNET and REST)

  async function inputPathToDepot(input: MultiStepInput, state: Partial<State>) {
    const isRest = state.connMode === "REST";
    state.depotPath = await input.showInputBox({
      title:        state.title!,
      step:         isRest ? 10 : 11,
      totalSteps:   state.totalSteps!,
      value:        state.depotPath || '_depot',
      prompt:       'Enter path to depot - ',
      validate:     validateValueIsRequiered,
      shouldResume: shouldResume
    });

    return (input: MultiStepInput) => inputStageMappedToBranch(input, state);
  }

  async function inputStageMappedToBranch(input: MultiStepInput, state: Partial<State>) {
    const isRest = state.connMode === "REST";
    state.stageBranch = await input.showInputBox({
      title:        state.title!,
      step:         isRest ? 11 : 12,
      totalSteps:   state.totalSteps!,
      value:        state.stageBranch || 'develop',
      prompt:       'Enter stage of this configuration mapped to branch (develop, test, master) - ',
      validate:     validateValueIsRequiered,
      shouldResume: shouldResume
    });

    if (state.connMode === "REST") {
      return (input: MultiStepInput) => inputSqlCli(input, state);
    }
    return (input: MultiStepInput) => inputInstallTooling(input, state);
  }

  async function inputInstallTooling(input: MultiStepInput, state: Partial<State>) {
    const answers = [{label:"Yes"}, {label:"No"}];

    state.includeDefaultTools = await input.showQuickPick({
      title:          state.title!,
      step:           13,
      totalSteps:     state.totalSteps!,
      items:          answers,
      activeItem:     answers[0],
      placeholder:    'Do you wish to generate and install default tooling? (Logger, utPLSQL, teplsql, tapi) - ',
      canSelectMany:  false,
      shouldResume:   shouldResume
    }).then(value => value.label);

    return (input: MultiStepInput) => inputSqlCli(input, state);
  }

  async function inputSqlCli(input: MultiStepInput, state: Partial<State>) {
    const isRest = state.connMode === "REST";
    const answers = [{label:"sqlcl"}, {label:"sqlplus"}];

    state.sqlcli = await input.showQuickPick({
      title:          state.title!,
      step:           isRest ? 12 : 14,
      totalSteps:     state.totalSteps!,
      items:          answers,
      activeItem:     answers[1],
      placeholder:    'Run installation and build tasks with either sql(cl) or sqlplus - ',
      canSelectMany:  false,
      shouldResume:   shouldResume
    }).then(value => value.label);

    if (state.connMode === "REST") {
      return (input: MultiStepInput) => inputDefaultLogPaths(input, state);
    }
    return (input: MultiStepInput) => inputDefaultApps(input, state);
  }

  async function inputDefaultApps(input: MultiStepInput, state: Partial<State>) {
    state.defaultApps = await input.showInputBox({
      title:        state.title!,
      step:         15,
      totalSteps:   state.totalSteps!,
      value:        '',
      prompt:       `Enter application IDs (comma separated) you wish to use initialy (100,101,...) - `,
      validate:     validateValueNotRequiered,
      shouldResume: shouldResume,
    });

    return (input: MultiStepInput) => inputDefaultModules(input, state);
  }

  async function inputDefaultModules(input: MultiStepInput, state: Partial<State>) {
    state.defaulsModules = await input.showInputBox({
      title:        state.title!,
      step:         16,
      totalSteps:   state.totalSteps!,
      value:        '',
      prompt:       `Enter restful Moduls (comma separated) you wish to use initialy (api,test,...) - `,
      validate:     validateValueNotRequiered,
      shouldResume: shouldResume,
    });

    return (input: MultiStepInput) => inputDefaultLogPaths(input, state);
  }

  async function inputDefaultLogPaths(input: MultiStepInput, state: Partial<State>) {
    const isRest = state.connMode === "REST";
    state.logtopath = await input.showInputBox({
      title:        state.title!,
      step:         isRest ? 13 : 17,
      totalSteps:   state.totalSteps!,
      value:        state.logtopath || '_logs',
      prompt:       `Enter path to place logfiles into after installation - `,
      validate:     validateValueIsRequiered,
      shouldResume: shouldResume,
    });
  }

  function shouldResume() {
    // Could show a notification with the option to resume.
    return new Promise<boolean>(() => {
      return true;
    });
  }

  async function validateValueIsRequiered(name: string) {
    return (name === undefined || name.length === 0) ? 'Value is required' : undefined;
  }

  async function validateRequiredValueOnlyNumbersAlphaUScore(name: string) {
    return (name === undefined || name.length === 0) ? 'Value is required' : (!name.toLowerCase().match(/^[0-9a-z_]+$/)) ? 'Value not a valid schema name' : undefined;
  }

  async function validateValueNotRequiered() {

    return undefined;
  }

  /********************************* */
  const state = await collectInputs();

  return state;
}