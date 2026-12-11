import React from "react";
import { Composition } from "remotion";
import { Scene } from "./Scene";
import { defaultSceneProps, type SceneProps } from "./types";

export const Root: React.FC = () => (
  <Composition
    id="Scene"
    component={Scene}
    durationInFrames={defaultSceneProps.durationInFrames}
    fps={defaultSceneProps.fps}
    width={defaultSceneProps.width}
    height={defaultSceneProps.height}
    defaultProps={defaultSceneProps}
    calculateMetadata={({ props }: { props: SceneProps }) => ({
      durationInFrames: props.durationInFrames,
      fps: props.fps,
      width: props.width,
      height: props.height,
    })}
  />
);
