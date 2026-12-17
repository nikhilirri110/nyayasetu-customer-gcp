import 'package:flutter/material.dart';

import 'motion.dart';

/// A grey placeholder block shown while data loads. Pulses slowly; holds still
/// when the phone asks for reduced motion.
class Skeleton extends StatelessWidget {
  const Skeleton({super.key, this.width, this.height = 14, this.radius = 6});

  /// Null stretches to the available width.
  final double? width;
  final double height;
  final double radius;

  /// A circle, for avatars.
  const Skeleton.circle({super.key, double size = 32})
    : width = size,
      height = size,
      radius = size / 2;

  @override
  Widget build(BuildContext context) {
    final ink = Theme.of(context).colorScheme.onSurface;
    return ExcludeSemantics(
      child: Pulse(
        child: Container(
          width: width,
          height: height,
          decoration: BoxDecoration(
            color: ink.withValues(alpha: 0.07),
            borderRadius: BorderRadius.circular(radius),
          ),
        ),
      ),
    );
  }
}

/// Placeholder for a loading list: [count] rows of an avatar and two lines.
/// Announces "Loading" once to screen readers.
class SkeletonList extends StatelessWidget {
  const SkeletonList({super.key, this.count = 6, this.padding = const EdgeInsets.all(16)});

  final int count;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Loading',
      liveRegion: true,
      child: Padding(
        padding: padding,
        child: Column(
          children: [
            for (var i = 0; i < count; i++)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 10),
                child: Row(
                  children: [
                    Skeleton.circle(),
                    SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Skeleton(width: 180),
                          SizedBox(height: 8),
                          Skeleton(width: 120, height: 11),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}
