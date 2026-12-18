import admin from "./admin";
import analytics from "./analytics";
import app from "./app";
import assistant from "./assistant";
import auth from "./auth";
import buyers from "./buyers";
import common from "./common";
import community from "./community";
import dashboard from "./dashboard";
import deal from "./deal";
import deals from "./deals";
import errors from "./errors";
import exit from "./exit";
import home from "./home";
import intake from "./intake";
import legal from "./legal";
import market from "./market";
import marketing from "./marketing";
import newsletter from "./newsletter";
import notifications from "./notifications";
import password from "./password";
import projects from "./projects";
import searches from "./searches";
import sell from "./sell";

// One namespace per area of the app; each file owns its English + Arabic copy.
export const messages = {
  admin,
  analytics,
  app,
  assistant,
  auth,
  buyers,
  common,
  community,
  dashboard,
  deal,
  deals,
  errors,
  exit,
  home,
  intake,
  legal,
  market,
  marketing,
  newsletter,
  notifications,
  password,
  projects,
  searches,
  sell,
};

export type Messages = typeof messages;
export type Namespace = keyof Messages;
export type Dict<N extends Namespace> = Messages[N]["en"];
