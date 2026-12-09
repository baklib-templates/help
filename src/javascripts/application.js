import { Application } from "@hotwired/stimulus";
import HelpUiController from "./controllers/help_ui_controller.js";
import TocController from "./controllers/toc_controller.js";
import ImagesViewerController from "./controllers/images_viewer_controller.js";
import LinkTargetController from "./controllers/link_target_controller.js";
import HelpAiPromptController from "./controllers/help_ai_prompt_controller.js";

const application = window.Stimulus || Application.start();
window.Stimulus = application;
application.register("help-ui", HelpUiController);
application.register("toc", TocController);
application.register("images-viewer", ImagesViewerController);
application.register("link-target", LinkTargetController);
application.register("help-ai-prompt", HelpAiPromptController);
