'use strict';
/**
 * bier_menu.js - the pages of Bier Cockpit's screen: the former iDrive menus, row by row (0.12.0). A row is
 * { setting: key } (label and values from app.json "settings"), { button: id, label }, { check: id, label }
 * (read only) or { status: id, label } (two lines the app writes). bier_shell.js draws them.
 */
module.exports = {
  "MAIN": {
    "title": "Bier Cockpit",
    "rows": [
      {
        "status": "STATUS_SUMMARY",
        "label": "Cockpit+ Status"
      },
      {
        "status": "TAB_GENERAL",
        "label": "General"
      },
      {
        "status": "TAB_CLUSTER",
        "label": "Cluster"
      },
      {
        "status": "TAB_HUD",
        "label": "HUD"
      },
      {
        "button": "BTN_DIAG",
        "label": "Live Telemetry & Diagnostics"
      }
    ]
  },
  "GENERAL": {
    "title": "General",
    "rows": [
      {
        "setting": "enabled"
      },
      {
        "setting": "displayTarget"
      },
      {
        "setting": "vehicle"
      },
      {
        "setting": "uiLanguage"
      },
      {
        "setting": "unitSystem"
      },
      {
        "button": "BTN_UNITS_MENU",
        "label": "Fine-tune units & oil threshold..."
      },
      {
        "setting": "smartAlerts"
      },
      {
        "button": "BTN_ALERTS_MENU",
        "label": "Preview smart alerts..."
      },
      {
        "setting": "demo"
      }
    ]
  },
  "UNITS": {
    "title": "Units & Thresholds",
    "rows": [
      {
        "setting": "tempUnit"
      },
      {
        "setting": "fuelEffUnit"
      },
      {
        "setting": "evEffUnit"
      },
      {
        "setting": "pressUnit"
      },
      {
        "setting": "coldOilC"
      }
    ]
  },
  "ALERTS": {
    "title": "Smart Alert Previews",
    "rows": [
      {
        "status": "ALERT_PREVIEW_STATUS",
        "label": "Active Alert Preview"
      },
      {
        "button": "ALERT_TPMS_LOW",
        "label": "TPMS Low Pressure (Amber)"
      },
      {
        "button": "ALERT_TPMS_CRIT",
        "label": "TPMS Critical Flat (Red)"
      },
      {
        "button": "ALERT_TPMS_HOT",
        "label": "TPMS Hot Tire (Amber)"
      },
      {
        "button": "ALERT_GBX_WARN",
        "label": "Gearbox Hot (Amber)"
      },
      {
        "button": "ALERT_GBX_CRIT",
        "label": "Gearbox Critical (Red)"
      },
      {
        "button": "ALERT_12V_SOC",
        "label": "12V Battery Low % (Amber)"
      },
      {
        "button": "ALERT_12V_VOLT",
        "label": "12V Battery Critical V (Red)"
      },
      {
        "button": "ALERT_CLEAR",
        "label": "Clear Active Preview"
      }
    ]
  },
  "CLUSTER": {
    "title": "Cluster",
    "rows": [
      {
        "button": "BTN_CLUSTER_BOXES",
        "label": "Black boxes behind the data..."
      },
      {
        "button": "BTN_CLUSTER_DATA",
        "label": "Move each readout on its own..."
      },
      {
        "button": "BTN_COCKPIT_NAV",
        "label": "FullView map, nav cards & speed..."
      },
      {
        "button": "BTN_LAYOUT_POS",
        "label": "Adjust widget positions (free X/Y)..."
      },
      {
        "setting": "widgetMedia"
      },
      {
        "setting": "widgetTrip"
      },
      {
        "setting": "widgetTpms"
      },
      {
        "check": "WIDGET_CHARGING",
        "label": "Right widget: Charging finish time (auto)"
      },
      {
        "setting": "belowSpeedLine1"
      },
      {
        "setting": "belowSpeedLine2"
      },
      {
        "setting": "belowSpeedPlate"
      },
      {
        "setting": "gearDisplay"
      },
      {
        "setting": "cabinTempDisplay"
      },
      {
        "setting": "brakeIndicator"
      },
      {
        "setting": "cornerLeftDisplay"
      },
      {
        "setting": "cornerRightDisplay"
      },
      {
        "setting": "hvSocGauge"
      },
      {
        "setting": "iceChargeBar"
      }
    ]
  },
  "COCKPIT_NAV": {
    "title": "Cluster Nav & Speed Layout",
    "rows": [
      {
        "setting": "mapHostMode"
      },
      {
        "setting": "bcKeepStrip"
      },
      {
        "setting": "bcAlerts"
      },
      {
        "setting": "bcMaxKw"
      },
      {
        "setting": "bcRedline"
      },
      {
        "setting": "mapMaskShape"
      },
      {
        "setting": "mapExtendLeft"
      },
      {
        "setting": "mapBezelFeather"
      },
      {
        "setting": "mapBezelFeatherCustomPx"
      },
      {
        "setting": "clusterTurnCard"
      },
      {
        "setting": "turnCardTriggerM"
      },
      {
        "setting": "turnCardAlign"
      },
      {
        "setting": "turnCardScale"
      },
      {
        "setting": "turnCardTextOffsetX"
      },
      {
        "setting": "turnCardPlate"
      },
      {
        "setting": "clusterEtaPill"
      },
      {
        "setting": "etaPillScale"
      },
      {
        "setting": "etaPillPlate"
      },
      {
        "setting": "clusterSpeedOverlay"
      },
      {
        "setting": "speedDisplayOffset"
      },
      {
        "setting": "speedFontStyle"
      },
      {
        "setting": "speedScale"
      },
      {
        "setting": "speedPlate"
      },
      {
        "button": "BTN_NAV_TO_POS",
        "label": "Adjust widget positions (free X/Y)..."
      }
    ]
  },
  "LAYOUT_POS": {
    "title": "Widget Position Studio",
    "rows": [
      {
        "setting": "posTarget"
      },
      {
        "setting": "posStep"
      },
      {
        "status": "POS_STATUS",
        "label": "Selected Widget Position"
      },
      {
        "button": "BTN_POS_LEFT",
        "label": "Move Left (-X)"
      },
      {
        "button": "BTN_POS_RIGHT",
        "label": "Move Right (+X)"
      },
      {
        "button": "BTN_POS_UP",
        "label": "Move Up (-Y)"
      },
      {
        "button": "BTN_POS_DOWN",
        "label": "Move Down (+Y)"
      },
      {
        "button": "BTN_POS_RESET_ONE",
        "label": "Reset Selected Widget (0, 0)"
      },
      {
        "button": "BTN_POS_RESET_ALL",
        "label": "Reset All Widget Positions"
      }
    ]
  },
  "HUD": {
    "title": "HUD",
    "rows": [
      {
        "setting": "hudNavMode"
      },
      {
        "setting": "hudHeadway"
      },
      {
        "setting": "hudLine1"
      },
      {
        "setting": "hudLine2"
      },
      {
        "setting": "hudLine3"
      },
      {
        "button": "BTN_HUD_TO_POS",
        "label": "Adjust HUD position (free X/Y)..."
      },
      {
        "button": "BTN_HUD_DATA",
        "label": "Move each readout on its own..."
      },
      {
        "button": "BTN_HUD_BOXES",
        "label": "Black boxes behind the data..."
      }
    ]
  },
  "BLACK_BOXES": {
    "title": "Black boxes",
    "rows": [
      {
        "status": "BOX_STATUS",
        "label": "Box"
      },
      {
        "button": "BOX_NEXT",
        "label": "Next box (1-4)"
      },
      {
        "button": "BOX_ON",
        "label": "This box on / off"
      },
      {
        "button": "BOX_SCREEN",
        "label": "Head-up display / Instrument cluster"
      },
      {
        "button": "BOX_LEFT",
        "label": "Move left"
      },
      {
        "button": "BOX_RIGHT",
        "label": "Move right"
      },
      {
        "button": "BOX_UP",
        "label": "Move up"
      },
      {
        "button": "BOX_DOWN",
        "label": "Move down"
      },
      {
        "button": "BOX_WIDER",
        "label": "Wider"
      },
      {
        "button": "BOX_NARROWER",
        "label": "Narrower"
      },
      {
        "button": "BOX_TALLER",
        "label": "Taller"
      },
      {
        "button": "BOX_LOWER",
        "label": "Less tall"
      },
      {
        "button": "BOX_RESET",
        "label": "Reset this box"
      }
    ]
  },
  "MOVE_DATA": {
    "title": "Move readouts",
    "rows": [
      {
        "status": "DATA_STATUS",
        "label": "Readout"
      },
      {
        "button": "DATA_NEXT",
        "label": "Next readout"
      },
      {
        "button": "DATA_PREVIOUS",
        "label": "Previous readout"
      },
      {
        "button": "DATA_LEFT",
        "label": "Move left"
      },
      {
        "button": "DATA_RIGHT",
        "label": "Move right"
      },
      {
        "button": "DATA_UP",
        "label": "Move up"
      },
      {
        "button": "DATA_DOWN",
        "label": "Move down"
      },
      {
        "button": "DATA_RESET",
        "label": "Reset this readout"
      },
      {
        "button": "DATA_DEMO",
        "label": "Example values on or off"
      },
      {
        "button": "DATA_RESET_ALL",
        "label": "Reset all readouts"
      }
    ]
  },
  "DIAG": {
    "title": "Live Telemetry & Diagnostics",
    "rows": [
      {
        "button": "BTN_READ_NOW",
        "label": "Read UDS Sensors Now"
      },
      {
        "button": "BTN_PROBE_BRAKE",
        "label": "Record 30s Brake & HUD Nav Probe"
      },
      {
        "status": "DIAG_RENDER",
        "label": "Cluster & HUD Renderer"
      },
      {
        "status": "DIAG_NAV",
        "label": "HUD Navigation & Mini-Map Detector"
      },
      {
        "status": "DIAG_HEADWAY",
        "label": "HUD Lead-Car Headway (GapVehicleAhead)"
      },
      {
        "status": "DIAG_MEDIA",
        "label": "Right Widget (Media & BC Button)"
      },
      {
        "status": "DIAG_CHARGING",
        "label": "Plug-In Charging & Finish Prognosis"
      },
      {
        "status": "DIAG_BRAKE_ECU",
        "label": "Brake ECU (DSC 0x29 Hydraulic & Regen)"
      },
      {
        "status": "DIAG_POWERTRAIN",
        "label": "Powertrain & Instant Efficiency"
      },
      {
        "status": "DIAG_BATTERY",
        "label": "HV Battery (Charge / Power / Temp)"
      },
      {
        "status": "DIAG_TEMPS",
        "label": "Engine & Gearbox Temperatures"
      },
      {
        "status": "DIAG_CHASSIS",
        "label": "Gearbox & Friction Brake"
      },
      {
        "status": "DIAG_UDS",
        "label": "Read-Only UDS & Aux Telemetry"
      }
    ]
  }
};
